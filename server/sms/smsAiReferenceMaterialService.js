import crypto from 'node:crypto'
import { systemQuery } from '../utils/dbSafeQuery.js'
import {
  hashReferenceNormalized,
  hashReferenceRaw,
  sanitizeReferencePasteText,
  splitReferencePasteBlocks,
} from './smsAiReferenceMaterialSanitize.js'
import { jaccardSimilarity } from './smsAiRecurringTextSimilarity.js'
import { defaultSmsAiReferenceClassifyDeps } from './smsAiRecurringOpenAiDeps.js'

const MAX_AI_CLASSIFY_CALLS = 6
const CLASSIFY_BATCH_SIZE = 8

function mapMaterialRow(row) {
  return {
    id: Number(row.id),
    insurer: String(row.insurer ?? ''),
    product: String(row.product ?? ''),
    topic: String(row.topic ?? ''),
    status: String(row.status),
    effectiveFrom: row.effective_from ? String(row.effective_from).slice(0, 10) : null,
    effectiveTo: row.effective_to ? String(row.effective_to).slice(0, 10) : null,
    normalizedText: String(row.normalized_text ?? ''),
    needsReviewReason: row.needs_review_reason ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }
}

export async function listReferenceMaterialsForScope(executor, scope, filters = {}) {
  const params = [scope.tenantId, scope.userId]
  let sql = `
    SELECT id, insurer, product, topic, status, effective_from, effective_to,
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
  const classifyDeps = {
    classifyBlocksBatch:
      deps.classifyBlocksBatch ?? defaultSmsAiReferenceClassifyDeps.classifyBlocksBatch,
    classifyBlock: deps.classifyBlock ?? defaultSmsAiReferenceClassifyDeps.classifyBlock,
  }

  const blocks = splitReferencePasteBlocks(pasteText)
  const summary = { created: 0, updated: 0, duplicate: 0, needsReview: 0 }
  let aiCalls = 0

  const pending = []
  for (const block of blocks.slice(0, 50)) {
    const raw = block
    const sanitized = sanitizeReferencePasteText(raw)
    if (!sanitized) {
      continue
    }
    const rawHash = hashReferenceRaw(raw)
    const normHash = hashReferenceNormalized(sanitized)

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

    pending.push({ raw, sanitized, rawHash, normHash })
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

  for (const item of pending) {
    const { raw, sanitized, rawHash, normHash } = item
    let meta = metaBySanitized.get(sanitized) ?? {
      insurer: 'unknown',
      product: 'unknown',
      topic: 'unknown',
      conflict: false,
    }

    const similar = await findSimilarMaterial(executor, scope, sanitized, meta)
    if (similar && similar.insurer === meta.insurer && similar.product === meta.product) {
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
      summary.updated += 1
      continue
    }

    const status = meta.conflict ? 'needs_review' : 'available'
    if (status === 'needs_review') {
      summary.needsReview += 1
    }

    await systemQuery(
      executor,
      `
      INSERT INTO sms_ai_reference_materials (
        tenant_id, user_id, ga_id,
        insurer, product, topic, status,
        raw_text, normalized_text, raw_hash, normalized_hash,
        needs_review_reason
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      `,
      [
        scope.tenantId,
        scope.userId,
        scope.gaId ?? null,
        String(meta.insurer ?? 'unknown'),
        String(meta.product ?? 'unknown'),
        String(meta.topic ?? 'unknown'),
        status,
        raw,
        sanitized,
        rawHash,
        normHash,
        meta.conflict ? 'conflicting_info' : null,
      ],
    )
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

export async function updateReferenceMaterialStatus(executor, scope, materialId, status) {
  const r = await systemQuery(
    executor,
    `
    UPDATE sms_ai_reference_materials
    SET status = $4, updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND deleted_at IS NULL
    RETURNING id
    `,
    [materialId, scope.tenantId, scope.userId, status],
  )
  if (!r.rowCount) {
    const err = new Error('sms_ai_reference_material_not_found')
    err.status = 404
    err.publicMessage = '참고자료를 찾을 수 없습니다.'
    throw err
  }
  return { id: materialId, status }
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

export function assertPasteNotInstructionOnly(text) {
  const trimmed = String(text ?? '').trim()
  if (/^(ignore|system|assistant|지시|명령)/i.test(trimmed)) {
    return { ok: false, reason: 'instruction_like_paste' }
  }
  return { ok: true }
}