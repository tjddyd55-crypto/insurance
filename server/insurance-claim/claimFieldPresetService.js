import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeFieldSpecList } from '../pdf-engine/schema/fieldSpec.js'
import { buildClaimPdfDocumentFingerprint, compareClaimPdfFingerprints } from './claimPdfDocumentFingerprint.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PRESET_DIR = path.join(__dirname, 'presets')

const PRESET_MANIFEST = [
  {
    presetId: 'hyundai-marine.claim_form.v1',
    companyMatch: ['hyundai-marine', '현대해상', 'hyundai marine'],
    documentType: 'claim_form',
    fileName: 'hyundai-marine.claim_form.v1.json',
  },
  {
    presetId: 'hyundai-marine.consent_form.v1',
    companyMatch: ['hyundai-marine', '현대해상', 'hyundai marine'],
    documentType: 'consent_form',
    fileName: 'hyundai-marine.consent_form.v1.json',
  },
  {
    presetId: 'meritz-fire.claim_form.v1',
    companyMatch: ['meritz-fire', 'meritz', '메리츠화재', '메리츠 화재'],
    documentType: 'claim_form',
    fileName: 'meritz-fire.claim_form.v1.json',
  },
  {
    presetId: 'meritz-fire.consent_form.v1',
    companyMatch: ['meritz-fire', 'meritz', '메리츠화재', '메리츠 화재'],
    documentType: 'consent_form',
    fileName: 'meritz-fire.consent_form.v1.json',
  },
  {
    presetId: 'lina-general.claim_form.v1',
    companyMatch: [
      'lina-general',
      '라이나손해보험',
      '라이나손보',
      '에이스아메리칸화재해상보험',
      '에이스손해보험',
    ],
    documentType: 'claim_form',
    fileName: 'lina-general.claim_form.v1.json',
  },
  {
    presetId: 'lina-general.consent_form.v1',
    companyMatch: [
      'lina-general',
      '라이나손해보험',
      '라이나손보',
      '에이스아메리칸화재해상보험',
      '에이스손해보험',
    ],
    documentType: 'consent_form',
    fileName: 'lina-general.consent_form.v1.json',
  },
  {
    presetId: 'db-insurance.claim_form.v1',
    companyMatch: ['db-insurance', 'DB손해보험', 'DB손보', '디비손해보험'],
    documentType: 'claim_form',
    fileName: 'db-insurance.claim_form.v1.json',
  },
  {
    presetId: 'db-insurance.consent_form.v1',
    companyMatch: ['db-insurance', 'DB손해보험', 'DB손보', '디비손해보험'],
    documentType: 'consent_form',
    fileName: 'db-insurance.consent_form.v1.json',
  },
  {
    presetId: 'heungkuk-fire.claim_form.v1',
    companyMatch: ['heungkuk-fire', '흥국화재', '흥국화재보험'],
    documentType: 'claim_form',
    fileName: 'heungkuk-fire.claim_form.v1.json',
  },
  {
    presetId: 'heungkuk-fire.consent_form.v1',
    companyMatch: ['heungkuk-fire', '흥국화재', '흥국화재보험'],
    documentType: 'consent_form',
    fileName: 'heungkuk-fire.consent_form.v1.json',
  },
  {
    presetId: 'kb-insurance.claim_form.v1',
    companyMatch: ['kb-insurance', 'KB손해보험', 'KB손보', '케이비손해보험', 'KB Insurance'],
    documentType: 'claim_form',
    fileName: 'kb-insurance.claim_form.v1.json',
  },
  {
    presetId: 'kb-insurance.consent_form.v1',
    companyMatch: ['kb-insurance', 'KB손해보험', 'KB손보', '케이비손해보험', 'KB Insurance'],
    documentType: 'consent_form',
    fileName: 'kb-insurance.consent_form.v1.json',
  },
  {
    presetId: 'hanwha-general.claim_form.v1',
    companyMatch: ['hanwha-general', '한화손해보험', '한화 손해', 'hanwha general'],
    documentType: 'claim_form',
    fileName: 'hanwha-general.claim_form.v1.json',
  },
  {
    presetId: 'hanwha-general.consent_form.v1',
    companyMatch: ['hanwha-general', '한화손해보험', '한화 손해', 'hanwha general'],
    documentType: 'consent_form',
    fileName: 'hanwha-general.consent_form.v1.json',
  },
  {
    presetId: 'hana-insurance.claim_form.v1',
    companyMatch: ['hana-insurance', '하나손해보험', '하나 손해', 'hana insurance'],
    documentType: 'claim_form',
    fileName: 'hana-insurance.claim_form.v1.json',
  },
  {
    presetId: 'hana-insurance.consent_form.v1',
    companyMatch: ['hana-insurance', '하나손해보험', '하나 손해', 'hana insurance'],
    documentType: 'consent_form',
    fileName: 'hana-insurance.consent_form.v1.json',
  },
  {
    presetId: 'nh-fire.claim_form.v1',
    companyMatch: ['nh-fire', 'NH농협손해보험', '농협손해보험', 'NH손보'],
    documentType: 'claim_form',
    fileName: 'nh-fire.claim_form.v1.json',
  },
  {
    presetId: 'nh-fire.consent_form.v1',
    companyMatch: ['nh-fire', 'NH농협손해보험', '농협손해보험', 'NH손보'],
    documentType: 'consent_form',
    fileName: 'nh-fire.consent_form.v1.json',
  },
  {
    presetId: 'aig-korea.claim_form.v1',
    companyMatch: ['aig-korea', 'AIG손해보험', 'AIG손보', 'aig손해보험'],
    documentType: 'claim_form',
    fileName: 'aig-korea.claim_form.v1.json',
  },
  {
    presetId: 'aig-korea.consent_form.v1',
    companyMatch: ['aig-korea', 'AIG손해보험', 'AIG손보', 'aig손해보험'],
    documentType: 'consent_form',
    fileName: 'aig-korea.consent_form.v1.json',
  },
  {
    presetId: 'axa-general.claim_form.v1',
    companyMatch: ['axa-general', 'AXA손해보험', '악사손해보험', 'AXA손보'],
    documentType: 'claim_form',
    fileName: 'axa-general.claim_form.v1.json',
  },
  {
    presetId: 'axa-general.consent_form.v1',
    companyMatch: ['axa-general', 'AXA손해보험', '악사손해보험', 'AXA손보'],
    documentType: 'consent_form',
    fileName: 'axa-general.consent_form.v1.json',
  },
  {
    presetId: 'lotte-insurance.claim_form.v1',
    companyMatch: ['lotte-insurance', '롯데손해보험', '롯데손보', 'lotteins'],
    documentType: 'claim_form',
    fileName: 'lotte-insurance.claim_form.v1.json',
  },
  {
    presetId: 'lotte-insurance.consent_form.v1',
    companyMatch: ['lotte-insurance', '롯데손해보험', '롯데손보', 'lotteins'],
    documentType: 'consent_form',
    fileName: 'lotte-insurance.consent_form.v1.json',
  },
  {
    presetId: 'bnp-cardif-life.claim_form.v1',
    companyMatch: ['bnp-cardif-life', 'BNP파리바카디프생명', '카디프생명'],
    documentType: 'claim_form',
    fileName: 'bnp-cardif-life.claim_form.v1.json',
  },
  {
    presetId: 'bnp-cardif-life.consent_form.v1',
    companyMatch: ['bnp-cardif-life', 'BNP파리바카디프생명', '카디프생명'],
    documentType: 'consent_form',
    fileName: 'bnp-cardif-life.consent_form.v1.json',
  },
  {
    presetId: 'nh-life.claim_form.v1',
    companyMatch: ['nh-life', 'NH농협생명', '농협생명'],
    documentType: 'claim_form',
    fileName: 'nh-life.claim_form.v1.json',
  },
  {
    presetId: 'nh-life.consent_form.v1',
    companyMatch: ['nh-life', 'NH농협생명', '농협생명'],
    documentType: 'consent_form',
    fileName: 'nh-life.consent_form.v1.json',
  },
  {
    presetId: 'lina-life.claim_form.v1',
    companyMatch: ['lina-life', '라이나생명'],
    documentType: 'claim_form',
    fileName: 'lina-life.claim_form.v1.json',
  },
  {
    presetId: 'lina-life.consent_form.v1',
    companyMatch: ['lina-life', '라이나생명'],
    documentType: 'consent_form',
    fileName: 'lina-life.consent_form.v1.json',
  },
  {
    presetId: 'samsung-life.claim_form.v1',
    companyMatch: ['samsung-life', '삼성생명'],
    documentType: 'claim_form',
    fileName: 'samsung-life.claim_form.v1.json',
  },
  {
    presetId: 'samsung-life.consent_form.v1',
    companyMatch: ['samsung-life', '삼성생명'],
    documentType: 'consent_form',
    fileName: 'samsung-life.consent_form.v1.json',
  },
  {
    presetId: 'chubb-life.claim_form.v1',
    companyMatch: ['chubb-life', '처브라이프', '처브라이프생명'],
    documentType: 'claim_form',
    fileName: 'chubb-life.claim_form.v1.json',
  },
  {
    presetId: 'chubb-life.consent_form.v1',
    companyMatch: ['chubb-life', '처브라이프', '처브라이프생명'],
    documentType: 'consent_form',
    fileName: 'chubb-life.consent_form.v1.json',
  },
  {
    presetId: 'shinhan-life.claim_form.v1',
    companyMatch: ['shinhan-life', '신한라이프', '신한라이프생명', '신한생명'],
    documentType: 'claim_form',
    fileName: 'shinhan-life.claim_form.v1.json',
  },
  {
    presetId: 'shinhan-life.consent_form.v1',
    companyMatch: ['shinhan-life', '신한라이프', '신한라이프생명', '신한생명'],
    documentType: 'consent_form',
    fileName: 'shinhan-life.consent_form.v1.json',
  },
  {
    presetId: 'aia-life.claim_form.v1',
    companyMatch: ['aia-life', 'AIA생명', '에이아이에이생명'],
    documentType: 'claim_form',
    fileName: 'aia-life.claim_form.v1.json',
  },
  {
    presetId: 'aia-life.consent_form.v1',
    companyMatch: ['aia-life', 'AIA생명', '에이아이에이생명'],
    documentType: 'consent_form',
    fileName: 'aia-life.consent_form.v1.json',
  },
  {
    presetId: 'hana-life.claim_form.v1',
    companyMatch: ['hana-life', '하나생명'],
    documentType: 'claim_form',
    fileName: 'hana-life.claim_form.v1.json',
  },
  {
    presetId: 'hana-life.consent_form.v1',
    companyMatch: ['hana-life', '하나생명'],
    documentType: 'consent_form',
    fileName: 'hana-life.consent_form.v1.json',
  },
  {
    presetId: 'hanwha-life.claim_form.v1',
    companyMatch: ['hanwha-life', '한화생명'],
    documentType: 'claim_form',
    fileName: 'hanwha-life.claim_form.v1.json',
  },
  {
    presetId: 'hanwha-life.consent_form.v1',
    companyMatch: ['hanwha-life', '한화생명'],
    documentType: 'consent_form',
    fileName: 'hanwha-life.consent_form.v1.json',
  },
  {
    presetId: 'heungkuk-life.claim_form.v1',
    companyMatch: ['heungkuk-life', '흥국생명'],
    documentType: 'claim_form',
    fileName: 'heungkuk-life.claim_form.v1.json',
  },
  {
    presetId: 'heungkuk-life.consent_form.v1',
    companyMatch: ['heungkuk-life', '흥국생명'],
    documentType: 'consent_form',
    fileName: 'heungkuk-life.consent_form.v1.json',
  },
  {
    presetId: 'mirae-asset-life.claim_form.v1',
    companyMatch: ['mirae-asset-life', '미래에셋생명', '미래에셋'],
    documentType: 'claim_form',
    fileName: 'mirae-asset-life.claim_form.v1.json',
  },
  {
    presetId: 'mirae-asset-life.consent_form.v1',
    companyMatch: ['mirae-asset-life', '미래에셋생명', '미래에셋'],
    documentType: 'consent_form',
    fileName: 'mirae-asset-life.consent_form.v1.json',
  },
  {
    presetId: 'tongyang-life.claim_form.v1',
    companyMatch: ['tongyang-life', '동양생명'],
    documentType: 'claim_form',
    fileName: 'tongyang-life.claim_form.v1.json',
  },
  {
    presetId: 'tongyang-life.consent_form.v1',
    companyMatch: ['tongyang-life', '동양생명'],
    documentType: 'consent_form',
    fileName: 'tongyang-life.consent_form.v1.json',
  },
  {
    presetId: 'metlife.claim_form.v1',
    companyMatch: ['metlife', '메트라이프', '메트라이프생명'],
    documentType: 'claim_form',
    fileName: 'metlife.claim_form.v1.json',
  },
  {
    presetId: 'metlife.consent_form.v1',
    companyMatch: ['metlife', '메트라이프', '메트라이프생명'],
    documentType: 'consent_form',
    fileName: 'metlife.consent_form.v1.json',
  },
  {
    presetId: 'db-life.claim_form.v1',
    companyMatch: ['db-life', 'DB생명', '디비생명'],
    documentType: 'claim_form',
    fileName: 'db-life.claim_form.v1.json',
  },
  {
    presetId: 'db-life.consent_form.v1',
    companyMatch: ['db-life', 'DB생명', '디비생명'],
    documentType: 'consent_form',
    fileName: 'db-life.consent_form.v1.json',
  },
  {
    presetId: 'im-life.claim_form.v1',
    companyMatch: ['im-life', 'iM라이프', '아이엠라이프', 'DGB생명'],
    documentType: 'claim_form',
    fileName: 'im-life.claim_form.v1.json',
  },
  {
    presetId: 'im-life.consent_form.v1',
    companyMatch: ['im-life', 'iM라이프', '아이엠라이프', 'DGB생명'],
    documentType: 'consent_form',
    fileName: 'im-life.consent_form.v1.json',
  },
  {
    presetId: 'kb-life.claim_form.v1',
    companyMatch: ['kb-life', 'KB라이프', 'KB라이프생명', 'KB생명'],
    documentType: 'claim_form',
    fileName: 'kb-life.claim_form.v1.json',
  },
  {
    presetId: 'kb-life.consent_form.v1',
    companyMatch: ['kb-life', 'KB라이프', 'KB라이프생명', 'KB생명'],
    documentType: 'consent_form',
    fileName: 'kb-life.consent_form.v1.json',
  },
  {
    presetId: 'kdb-life.claim_form.v1',
    companyMatch: ['kdb-life', 'KDB생명', '산은생명'],
    documentType: 'claim_form',
    fileName: 'kdb-life.claim_form.v1.json',
  },
  {
    presetId: 'kdb-life.consent_form.v1',
    companyMatch: ['kdb-life', 'KDB생명', '산은생명'],
    documentType: 'consent_form',
    fileName: 'kdb-life.consent_form.v1.json',
  },
  {
    presetId: 'kyobo-life.claim_form.v1',
    companyMatch: ['kyobo-life', '교보생명'],
    documentType: 'claim_form',
    fileName: 'kyobo-life.claim_form.v1.json',
  },
  {
    presetId: 'kyobo-life.consent_form.v1',
    companyMatch: ['kyobo-life', '교보생명'],
    documentType: 'consent_form',
    fileName: 'kyobo-life.consent_form.v1.json',
  },
  {
    presetId: 'abl-life.claim_form.v1',
    companyMatch: ['abl-life', 'ABL생명', '에이비엘생명'],
    documentType: 'claim_form',
    fileName: 'abl-life.claim_form.v1.json',
  },
  {
    presetId: 'abl-life.consent_form.v1',
    companyMatch: ['abl-life', 'ABL생명', '에이비엘생명'],
    documentType: 'consent_form',
    fileName: 'abl-life.consent_form.v1.json',
  },
  {
    presetId: 'samsung-fire.claim_form.v1',
    companyMatch: ['samsung-fire', '삼성화재', '삼성화재해상보험'],
    documentType: 'claim_form',
    fileName: 'samsung-fire.claim_form.v1.json',
  },
  {
    presetId: 'samsung-fire.consent_form.v1',
    companyMatch: ['samsung-fire', '삼성화재', '삼성화재해상보험'],
    documentType: 'consent_form',
    fileName: 'samsung-fire.consent_form.v1.json',
  },
  {
    presetId: 'yebyeol-general.claim_form.v1',
    companyMatch: ['yebyeol-general', '예별손해보험', 'MG손해보험', '엠지손해보험'],
    documentType: 'claim_form',
    fileName: 'yebyeol-general.claim_form.v1.json',
  },
  {
    presetId: 'yebyeol-general.consent_form.v1',
    companyMatch: ['yebyeol-general', '예별손해보험', 'MG손해보험', '엠지손해보험'],
    documentType: 'consent_form',
    fileName: 'yebyeol-general.consent_form.v1.json',
  },
  {
    presetId: 'fubon-hyundai-life.claim_form.v1',
    companyMatch: ['fubon-hyundai-life', '푸본현대생명', '푸본현대'],
    documentType: 'claim_form',
    fileName: 'fubon-hyundai-life.claim_form.v1.json',
  },
  {
    presetId: 'fubon-hyundai-life.consent_form.v1',
    companyMatch: ['fubon-hyundai-life', '푸본현대생명', '푸본현대'],
    documentType: 'consent_form',
    fileName: 'fubon-hyundai-life.consent_form.v1.json',
  },
]

function normalizeCompanyName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

/** 프리셋 적용 게이트 — 공백 제거 후 소문자 (문서·매칭 토큰 동일 규칙). */
export function normalizeCompanyNameForPresetGate(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
}

export function resolvePresetCompanyMatchList(preset) {
  const presetId = preset?.presetId
  const fromManifest = PRESET_MANIFEST.find((row) => row.presetId === presetId)?.companyMatch
  if (Array.isArray(fromManifest) && fromManifest.length > 0) return fromManifest
  const fromPreset = preset?.companyMatch
  return Array.isArray(fromPreset) ? fromPreset : []
}

/**
 * @param {object} preset
 * @param {{ companyName?: string | null, documentType?: string | null }} context
 */
export function compareClaimPresetDocumentContext(preset, context = {}) {
  const reasons = []
  const companyName = context.companyName != null ? String(context.companyName).trim() : ''
  if (companyName) {
    const docNorm = normalizeCompanyNameForPresetGate(companyName)
    const companyMatch = resolvePresetCompanyMatchList(preset)
    const matched = companyMatch.some((token) => {
      const tokenNorm = normalizeCompanyNameForPresetGate(token)
      return tokenNorm && (docNorm.includes(tokenNorm) || tokenNorm.includes(docNorm))
    })
    if (!matched) {
      reasons.push(`보험회사 불일치 (프리셋: ${companyMatch.join(', ')}, 문서: ${companyName})`)
    }
  }
  const documentType = context.documentType != null ? String(context.documentType).trim() : ''
  const presetDocType = preset?.documentType != null ? String(preset.documentType).trim() : ''
  if (documentType && presetDocType && documentType !== presetDocType) {
    reasons.push(`문서 유형 불일치 (프리셋: ${presetDocType}, 문서: ${documentType})`)
  }
  return { ok: reasons.length === 0, reasons }
}

export function listClaimFieldPresets() {
  return PRESET_MANIFEST.map(({ presetId, companyMatch, documentType, fileName }) => ({
    presetId,
    companyMatch,
    documentType,
    fileName,
  }))
}

export function resolvePresetManifestForCompany(companyName, documentType) {
  const norm = normalizeCompanyName(companyName)
  // 정확히 일치하는 토큰 우선 (예: 'KDB생명'이 부분일치로 'DB생명'(db-life)에 잡히지 않도록)
  const exact = PRESET_MANIFEST.find(
    (row) => row.documentType === documentType && row.companyMatch.some((m) => normalizeCompanyName(m) === norm),
  )
  if (exact) return exact
  return (
    PRESET_MANIFEST.find((row) => {
      if (row.documentType !== documentType) return false
      return row.companyMatch.some((m) => norm.includes(normalizeCompanyName(m)) || normalizeCompanyName(m).includes(norm))
    }) ?? null
  )
}

export async function loadClaimFieldPresetById(presetId) {
  const row = PRESET_MANIFEST.find((item) => item.presetId === presetId)
  if (!row) return null
  const raw = await readFile(path.join(PRESET_DIR, row.fileName), 'utf8')
  return JSON.parse(raw)
}

export async function loadClaimFieldPresetForCompany(companyName, documentType) {
  const row = resolvePresetManifestForCompany(companyName, documentType)
  if (!row) return null
  return loadClaimFieldPresetById(row.presetId)
}

function fieldKeySet(fields) {
  return new Set(fields.map((f) => String(f.fieldKey ?? '')).filter(Boolean))
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} existing
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} presetFields
 * @param {'merge_missing' | 'replace_all'} mode
 */
export function buildClaimFieldPresetApplyPlan(existing, presetFields, mode) {
  const existingKeys = fieldKeySet(existing)
  if (mode === 'replace_all') {
    return {
      mode,
      fields: presetFields.map((f) => ({ ...f })),
      addedKeys: presetFields.map((f) => f.fieldKey),
      updatedKeys: [],
      preservedKeys: [],
    }
  }
  const merged = existing.map((f) => ({ ...f }))
  const addedKeys = []
  for (const preset of presetFields) {
    const key = String(preset.fieldKey ?? '')
    if (!key || existingKeys.has(key)) {
      continue
    }
    merged.push({ ...preset })
    addedKeys.push(key)
  }
  merged.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
  return {
    mode: 'merge_missing',
    fields: merged,
    addedKeys,
    updatedKeys: [],
    preservedKeys: [...existingKeys],
  }
}

export function compareClaimFieldsWithPreset(existing, presetFields) {
  const byKey = new Map(existing.map((f) => [String(f.fieldKey), f]))
  const missing = []
  const matched = []
  for (const preset of presetFields) {
    const key = String(preset.fieldKey ?? '')
    if (!key) continue
    if (byKey.has(key)) {
      matched.push(key)
    } else {
      missing.push(key)
    }
  }
  const extra = existing
    .map((f) => String(f.fieldKey ?? ''))
    .filter((key) => key && !presetFields.some((p) => String(p.fieldKey) === key))
  return { missing, matched, extra, presetFieldCount: presetFields.length, existingFieldCount: existing.length }
}

export async function verifyClaimDocumentMatchesPreset(preset, pdfBuffer, context = {}) {
  const fingerprint = await buildClaimPdfDocumentFingerprint(pdfBuffer)
  const sourceMeta = preset?.sourcePdf ?? {}
  const fingerprintCompare = compareClaimPdfFingerprints(sourceMeta, fingerprint)
  const contextCompare = compareClaimPresetDocumentContext(preset, context)
  const reasons = [...fingerprintCompare.reasons, ...contextCompare.reasons]
  return {
    fingerprint,
    compare: { ok: reasons.length === 0, reasons },
  }
}

export function normalizePresetFields(rawFields) {
  return normalizeFieldSpecList(rawFields)
}