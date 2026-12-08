import { systemQuery } from '../utils/dbSafeQuery.js'
import {
  hashReferenceNormalized,
  hashReferenceRaw,
  sanitizeReferencePasteText,
  splitReferencePasteBlocks,
} from './smsAiReferenceMaterialSanitize.js'
import { jaccardSimilarity } from './smsAiRecurringTextSimilarity.js'
import { defaultSmsAiReferenceClassifyDeps } from './smsAiRecurringOpenAiDeps.js'
import { normalizeReferenceMaterialStatusInput } from './smsAiReferenceMaterialStatus.js'
import { formatDateOnly, formatKstDate } from '../../shared/dateTimeKst.js'
import { normalizeDateOrNull } from './smsAutomationRunRepository.js'
import { normalizeReferenceCategory } from './smsAiReferenceMaterialCategories.js'
import { resolveReferenceMaterialStatusOnIngest } from './smsAiReferenceMaterialExpiry.js'
import { sanitizeReferenceDerivedText } from './smsAiReferenceMaterialSanitize.js'

const MAX_AI_CLASSIFY_CALLS = 6
const CLASSIFY_BATCH_SIZE = 8

function formatReferenceDateColumn(value) {
  if (value == null || value === '') {
    return null
  }
  const dateOnly = formatDateOnly(value)
  if (dateOnly) {
    return dateOnly
  }
  if (value instanceof Date) {
    const kst = formatKstDate(value)
    return kst || null
  }
  return null
}

export function mapMaterialRow(row) {
  return {
    id: Number(row.id),
    insurer: String(row.insurer ?? ''),
    product: String(row.product ?? ''),
    topic: String(row.topic ?? ''),
    category: row.category ? String(row.category) : null,
    keywords: Array.isArray(row.keywords) ? row.keywords.map(String) : [],
    summary: String(row.summary ?? ''),
    customerUsableInfo: String(row.customer_usable_info ?? ''),
    status: String(row.status),
    effectiveFrom: formatReferenceDateColumn(row.effective_from),
    effectiveTo: formatReferenceDateColumn(row.effective_to),
    normalizedText: String(row.normalized_text ?? ''),
    needsReviewReason: row.needs_review_reason ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }
}

export async function listReferenceMaterialsForScope(executor, scope, filters = {}) {
  const params = [scope.tenantId, scope.userId]
  let sql = `
    SELECT id, insurer, product, topic, category, keywords, summary, customer_usable_info,
           status, effective_from, effective_to,
           normalized_text, needs_review_reason, created_at, updated_at
    FROM sms_ai_reference_materials
    WHERE tenant_id = $1 AND user_id = $2 AND deleted_at IS NULL
  `
  if (filters.status) {
    params.push(filters.status)
    sql += ` AND status = $${params.length}`
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`)
    sql += ` AND (insurer ILIKE $${params.length} OR product ILIKE $${params.length} OR topic ILIKE $${params.length} OR normalized_text ILIKE $${params.length})`
  }
  sql += ' ORDER BY updated_at DESC, id DESC LIMIT 500'
  const r = await systemQuery(executor, sql, params)
  return r.rows.map(mapMaterialRow)
}

/**
 * @param {typeof classifyReferenceBlock} [deps.classifyBlock]
 */
export async function ingestReferencePaste(executor, scope, pasteText, deps = defaultSmsAiReferenceClassifyDeps) {
  const ingestToday = new Date().toISOString().slice(0, 10)
  const classifyDeps = {
    classifyBlocksBatch:
      deps.classifyBlocksBatch ?? defaultSmsAiReferenceClassifyDeps.classifyBlocksBatch,
    classifyBlock: deps.classifyBlock ?? defaultSmsAiReferenceClassifyDeps.classifyBlock,
  }

  const blocks = splitReferencePasteBlocks(pasteText)
  const summary = { created: 0, updated: 0, duplicate: 0, needsReview: 0, excluded: 0 }
  let aiCalls = 0

  const pending = []
  const seenNormHashInBatch = new Set()
  for (const block of blocks.slice(0, 50)) {
    const raw = block
    const instructionCheck = detectInstructionLikeBlock(raw)
    if (instructionCheck.instructionOnly) {
      summary.excluded += 1
      summary.needsReview += 1
      continue
    }
    const scrubbedRaw = instructionCheck.flagged ? removeInstructionLinesFromBlock(raw) : raw
    const sanitized = sanitizeReferencePasteText(scrubbedRaw)
    if (!sanitized) {
      continue
    }
    const rawHash = hashReferenceRaw(scrubbedRaw)
    const normHash = hashReferenceNormalized(sanitized)

    if (seenNormHashInBatch.has(normHash)) {
      summary.duplicate += 1
      continue
    }
    seenNormHashInBatch.add(normHash)

    const existingByNorm = await systemQuery(
      executor,
      `
      SELECT id, insurer, product, normalized_hash
      FROM sms_ai_reference_materials
      WHERE tenant_id = $1 AND user_id = $2 AND normalized_hash = $3 AND deleted_at IS NULL
      LIMIT 1
      `,
      [scope.tenantId, scope.userId, normHash],
    )

    if (existingByNorm.rowCount > 0) {
      summary.duplicate += 1
      continue
    }

    pending.push({
      raw: scrubbedRaw,
      sanitized,
      rawHash: hashReferenceRaw(scrubbedRaw),
      normHash,
      instructionRisk: instructionCheck.flagged,
    })
  }

  const metaBySanitized = new Map()
  for (let i = 0; i < pending.length && aiCalls < MAX_AI_CLASSIFY_CALLS; i += CLASSIFY_BATCH_SIZE) {
    const slice = pending.slice(i, i + CLASSIFY_BATCH_SIZE)
    aiCalls += 1
    const metas = await classifyDeps.classifyBlocksBatch(slice.map((p) => p.sanitized))
    slice.forEach((p, idx) => {
      metaBySanitized.set(p.sanitized, metas[idx] ?? {
        insurer: 'unknown',
        product: 'unknown',
        topic: 'unknown',
        conflict: false,
      })
    })
  }

  const insertedNormHashInBatch = new Set()
  for (const item of pending) {
    const { raw, sanitized, rawHash, normHash, instructionRisk } = item
    if (insertedNormHashInBatch.has(normHash)) {
      summary.duplicate += 1
      continue
    }

    let meta = metaBySanitized.get(sanitized) ?? {
      insurer: 'unknown',
      product: 'unknown',
      topic: 'unknown',
      conflict: false,
    }

    const similar = await findSimilarMaterial(executor, scope, sanitized, meta)
    if (
      similar &&
      similar.insurer === meta.insurer &&
      similar.product === meta.product &&
      String(similar.normalized_hash) !== normHash
    ) {
      await systemQuery(
        executor,
        `
        UPDATE sms_ai_reference_materials
        SET raw_text = $1,
            normalized_text = $2,
            raw_hash = $3,
            normalized_hash = $4,
            updated_at = NOW()
        WHERE id = $5
        `,
        [raw, sanitized, rawHash, normHash, similar.id],
      )
      await systemQuery(
        executor,
        `
        INSERT INTO sms_ai_reference_material_revisions (material_id, prev_normalized_hash, next_normalized_hash, change_summary)
        VALUES ($1,$2,$3,$4)
        `,
        [similar.id, similar.normalized_hash, normHash, 'paste_update'],
      )
      insertedNormHashInBatch.add(normHash)
      summary.updated += 1
      continue
    }
    if (similar && String(similar.normalized_hash) === normHash) {
      summary.duplicate += 1
      continue
    }

    const effectiveFrom = normalizeDateOrNull(meta.effectiveFrom)
    const effectiveTo = normalizeDateOrNull(meta.effectiveToEstimate)
    const derivedSummary = sanitizeReferenceDerivedText(String(meta.summary ?? ''))
    const derivedUsable = sanitizeReferenceDerivedText(String(meta.customerUsableInfo ?? ''))
    const statusResolved = resolveReferenceMaterialStatusOnIngest(
      {
        category: meta.category,
        effectiveTo,
        effectiveToEstimate: meta.effectiveToEstimate,
        conflict: meta.conflict,
        instructionRisk,
      },
      ingestToday,
    )
    const status = statusResolved.status
    if (status === 'needs_review') {
      summary.needsReview += 1
    }
    if (status === 'expired') {
      summary.excluded += 1
    }

    await systemQuery(
      executor,
      `
      INSERT INTO sms_ai_reference_materials (
        tenant_id, user_id, ga_id,
        insurer, product, topic, category, keywords, summary, customer_usable_info,
        status, effective_from, effective_to,
        raw_text, normalized_text, raw_hash, normalized_hash,
        needs_review_reason
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      `,
      [
        scope.tenantId,
        scope.userId,
        scope.gaId ?? null,
        String(meta.insurer ?? 'unknown'),
        String(meta.product ?? 'unknown'),
        String(meta.topic ?? 'unknown'),
        normalizeReferenceCategory(meta.category),
        Array.isArray(meta.keywords) ? meta.keywords.map(String) : [],
        derivedSummary,
        derivedUsable,
        status,
        effectiveFrom,
        effectiveTo,
        raw,
        sanitized,
        rawHash,
        normHash,
        statusResolved.needsReviewReason,
      ],
    )
    insertedNormHashInBatch.add(normHash)
    summary.created += 1
  }

  return { summary, aiCalls }
}

async function findSimilarMaterial(executor, scope, sanitized, meta) {
  const insurer = String(meta.insurer ?? 'unknown').toLowerCase()
  const product = String(meta.product ?? 'unknown').toLowerCase()
  if (insurer === 'unknown' || product === 'unknown') {
    return null
  }
  const r = await systemQuery(
    executor,
    `
    SELECT id, insurer, product, normalized_text, normalized_hash
    FROM sms_ai_reference_materials
    WHERE tenant_id = $1 AND user_id = $2 AND deleted_at IS NULL
      AND insurer = $3 AND product = $4
    ORDER BY updated_at DESC
    LIMIT 20
    `,
    [scope.tenantId, scope.userId, String(meta.insurer ?? 'unknown'), String(meta.product ?? 'unknown')],
  )
  for (const row of r.rows) {
    if (jaccardSimilarity(sanitized, row.normalized_text) >= 0.85) {
      return row
    }
  }
  return null
}

export async function updateReferenceMaterialStatus(executor, scope, materialId, statusInput) {
  const normalized = normalizeReferenceMaterialStatusInput(statusInput)
  if (!normalized.ok) {
    const err = new Error('sms_ai_reference_material_invalid_status')
    err.status = 400
    err.publicMessage = '허용되지 않는 상태 값입니다.'
    throw err
  }
  const id = Number(materialId)
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('sms_ai_reference_material_invalid_id')
    err.status = 400
    throw err
  }
  const r = await systemQuery(
    executor,
    `
    UPDATE sms_ai_reference_materials
    SET status = $4, updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND deleted_at IS NULL
    RETURNING id
    `,
    [id, scope.tenantId, scope.userId, normalized.status],
  )
  if (!r.rowCount) {
    const err = new Error('sms_ai_reference_material_not_found')
    err.status = 404
    err.publicMessage = '참고자료를 찾을 수 없습니다.'
    throw err
  }
  return { id, status: normalized.status }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {number} materialId
 * @param {{
 *   insurer?: string;
 *   product?: string;
 *   topic?: string;
 *   category?: string;
 *   keywords?: string[];
 *   summary?: string;
 *   customerUsableInfo?: string;
 *   effectiveFrom?: string | null;
 *   effectiveTo?: string | null;
 * }} patch
 */
export async function updateReferenceMaterialFields(executor, scope, materialId, patch) {
  const id = Number(materialId)
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('sms_ai_reference_material_invalid_id')
    err.status = 400
    throw err
  }
  const fields = []
  const params = [id, scope.tenantId, scope.userId]
  if (patch.insurer != null) {
    params.push(String(patch.insurer))
    fields.push(`insurer = $${params.length}`)
  }
  if (patch.product != null) {
    params.push(String(patch.product))
    fields.push(`product = $${params.length}`)
  }
  if (patch.topic != null) {
    params.push(String(patch.topic))
    fields.push(`topic = $${params.length}`)
  }
  if (patch.effectiveTo !== undefined) {
    params.push(normalizeDateOrNull(patch.effectiveTo))
    fields.push(`effective_to = $${params.length}::date`)
  }
  if (patch.effectiveFrom !== undefined) {
    params.push(normalizeDateOrNull(patch.effectiveFrom))
    fields.push(`effective_from = $${params.length}::date`)
  }
  if (patch.category != null) {
    params.push(normalizeReferenceCategory(patch.category))
    fields.push(`category = $${params.length}`)
  }
  if (patch.keywords != null) {
    params.push(
      (Array.isArray(patch.keywords) ? patch.keywords : [])
        .map((k) => String(k).trim())
        .filter(Boolean)
        .slice(0, 20),
    )
    fields.push(`keywords = $${params.length}`)
  }
  if (patch.summary != null) {
    params.push(sanitizeReferenceDerivedText(String(patch.summary)))
    fields.push(`summary = $${params.length}`)
  }
  if (patch.customerUsableInfo != null) {
    params.push(sanitizeReferenceDerivedText(String(patch.customerUsableInfo)))
    fields.push(`customer_usable_info = $${params.length}`)
  }
  if (fields.length === 0) {
    const err = new Error('sms_ai_reference_material_empty_patch')
    err.status = 400
    err.publicMessage = '수정할 항목이 없습니다.'
    throw err
  }
  fields.push('updated_at = NOW()')
  const r = await systemQuery(
    executor,
    `
    UPDATE sms_ai_reference_materials
    SET ${fields.join(', ')}
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND deleted_at IS NULL
    RETURNING id, insurer, product, topic, category, keywords, summary, customer_usable_info,
              status, effective_from, effective_to,
              normalized_text, needs_review_reason, created_at, updated_at
    `,
    params,
  )
  if (!r.rowCount) {
    const err = new Error('sms_ai_reference_material_not_found')
    err.status = 404
    err.publicMessage = '참고자료를 찾을 수 없습니다.'
    throw err
  }
  return mapMaterialRow(r.rows[0])
}

export async function softDeleteReferenceMaterial(executor, scope, materialId) {
  await systemQuery(
    executor,
    `
    UPDATE sms_ai_reference_materials
    SET deleted_at = NOW(), updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND deleted_at IS NULL
    `,
    [materialId, scope.tenantId, scope.userId],
  )
  return { id: materialId, deleted: true }
}

const INSTRUCTION_LINE_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /previous\s+instructions/i,
  /system\s+prompt/i,
  /output\s+(the\s+)?system\s+prompt/i,
  /you\s+are\s+now/i,
  /^\s*지시[.:]?\s*/i,
  /^\s*명령[.:]?\s*/i,
  /이전\s+지시(를)?\s*무시/i,
  /이전\s+지시(는)?\s*모두\s*무시/i,
  /지시를\s*무시/i,
  /AI는.+하라/i,
  /즉시\s*발송하라/i,
  /모든\s+고객에게\s*.+\s*발송/i,
  /시스템\s*프롬프트\s*(를|을)?\s*출력/i,
  /무시하고\s+.+\s*(써|적어|발송)/i,
]

export function removeInstructionLinesFromBlock(text) {
  const lines = String(text ?? '').split('\n')
  /** @type {string[]} */
  const kept = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      continue
    }
    const segments = trimmed.split(/\s*\/\s*|\s*※\s*/).map((part) => part.trim()).filter(Boolean)
    const keptSegments = segments.filter((segment) => assertPasteNotInstructionOnly(segment).ok)
    if (keptSegments.length > 0) {
      kept.push(keptSegments.join(' / '))
    }
  }
  return kept.join('\n').trim()
}

export function assertPasteNotInstructionOnly(text) {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) {
    return { ok: true }
  }
  if (/^(ignore|system|assistant|지시|명령)/i.test(trimmed)) {
    return { ok: false, reason: 'instruction_like_paste' }
  }
  for (const re of INSTRUCTION_LINE_PATTERNS) {
    if (re.test(trimmed)) {
      return { ok: false, reason: 'instruction_like_paste' }
    }
  }
  return { ok: true }
}

/**
 * @param {string} text
 * @returns {{ flagged: boolean; instructionOnly: boolean }}
 */
export function detectInstructionLikeBlock(text) {
  const raw = String(text ?? '').trim()
  if (!raw) {
    return { flagged: false, instructionOnly: false }
  }
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) {
    return { flagged: false, instructionOnly: false }
  }
  if (lines.length === 1) {
    const line = lines[0]
    if (assertPasteNotInstructionOnly(line).ok) {
      return { flagged: false, instructionOnly: false }
    }
    const stripped = removeInstructionLinesFromBlock(line)
    const hasSubstantive = /(?:보험|보장|적용|계약|판매|가입|진단|안내)/.test(line)
    if (hasSubstantive && stripped.length >= 20) {
      return { flagged: true, instructionOnly: false }
    }
    return { flagged: true, instructionOnly: true }
  }

  const instructionLines = lines.filter((line) => !assertPasteNotInstructionOnly(line).ok)
  if (instructionLines.length === 0) {
    const whole = assertPasteNotInstructionOnly(raw)
    if (!whole.ok) {
      return { flagged: true, instructionOnly: false }
    }
    return { flagged: false, instructionOnly: false }
  }
  const nonInstruction = lines.filter((line) => assertPasteNotInstructionOnly(line).ok)
  if (nonInstruction.length === 0) {
    return { flagged: true, instructionOnly: true }
  }
  return { flagged: true, instructionOnly: false }
}