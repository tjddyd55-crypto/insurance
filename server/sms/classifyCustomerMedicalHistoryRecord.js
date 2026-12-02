import {
  resolveMedicationHistoryNote,
  resolveTreatmentHistoryNote,
} from '../lib/customerMedicalHistory.js'

export const MEDICAL_HISTORY_RECORD = Object.freeze({
  NOT_RECORDED: 'NOT_RECORDED',
  RECORDED: 'RECORDED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
})

const NOT_RECORDED_PHRASES = [
  '병력 없음',
  '병력없음',
  '특이사항 없음',
  '건강상 이상 없음',
  '상담 예정',
  '연락 예정',
]

const RECORDED_MARKERS = [
  /(?:질병|질환|진단|치료|투약|복용|수술|입원|통원)/,
  /(?:고혈압|당뇨|암|심장|뇌졸중|허리|디스크|갑상선|간염|결핵|천식)/,
  /(?:약)\s*(?:복용|처방|투여)/,
]

const CONSULTATION_MARKERS = [
  /(?:상담|안내|연락|검토|예정|문의|전화|방문)/,
  /(?:보험|가입|갱신|설계|설명)/,
]

function trimNote(value) {
  return String(value ?? '').trim()
}

function splitClauses(text) {
  return String(text ?? '')
    .split(/[\n,;·/]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function normalizedIncludesPhrase(text, phrase) {
  const hay = trimNote(text).replace(/\s+/g, '')
  const needle = phrase.replace(/\s+/g, '')
  return hay.includes(needle)
}

function isExplicitNotRecorded(text) {
  return NOT_RECORDED_PHRASES.some((phrase) => normalizedIncludesPhrase(text, phrase))
}

function clauseNegatesMedical(clause) {
  const c = trimNote(clause)
  return /(?:없음|없어|없습니다|해당\s*없음|특이\s*없)/.test(c) &&
    /(?:병력|입원|수술|치료|투약|복용|약|진단|질환)/.test(c)
}

function clauseIndicatesRecorded(clause) {
  const c = trimNote(clause)
  if (!c || clauseNegatesMedical(c)) return false
  return RECORDED_MARKERS.some((re) => re.test(c))
}

function isConsultationOnlyClause(clause) {
  const c = trimNote(clause)
  if (!c || isExplicitNotRecorded(c) || clauseIndicatesRecorded(c)) return false
  return CONSULTATION_MARKERS.some((re) => re.test(c))
}

function classifyTextBlob(text) {
  const trimmed = trimNote(text)
  if (!trimmed) {
    return MEDICAL_HISTORY_RECORD.NOT_RECORDED
  }
  if (isExplicitNotRecorded(trimmed)) {
    return MEDICAL_HISTORY_RECORD.NOT_RECORDED
  }

  const clauses = splitClauses(trimmed)
  const targetClauses = clauses.length ? clauses : [trimmed]
  let recorded = false
  let ambiguous = false
  let consultOnly = true

  for (const clause of targetClauses) {
    if (clauseIndicatesRecorded(clause)) {
      recorded = true
      consultOnly = false
      continue
    }
    if (clauseNegatesMedical(clause) || isExplicitNotRecorded(clause)) {
      continue
    }
    if (isConsultationOnlyClause(clause)) {
      continue
    }
    consultOnly = false
    if (trimNote(clause).length >= 4) {
      ambiguous = true
    }
  }

  if (recorded) return MEDICAL_HISTORY_RECORD.RECORDED
  if (ambiguous) return MEDICAL_HISTORY_RECORD.NEEDS_REVIEW
  if (consultOnly) return MEDICAL_HISTORY_RECORD.NOT_RECORDED
  return MEDICAL_HISTORY_RECORD.NEEDS_REVIEW
}

function structuredNotesText(notes) {
  const treatment = resolveTreatmentHistoryNote(notes, null)
  const medication = resolveMedicationHistoryNote(notes)
  return [treatment, medication].filter(Boolean).join('\n')
}

function legacyTextWhenUnused(notes, legacyMedical) {
  const structured = structuredNotesText(notes)
  if (structured) return ''
  return trimNote(legacyMedical)
}

/**
 * @param {{ notes?: unknown; medical?: string | null }} customerRow
 */
export function classifyCustomerMedicalHistoryRecord(customerRow) {
  const structuredText = structuredNotesText(customerRow?.notes)
  const legacyText = trimNote(customerRow?.medical)
  const structuredKind = classifyTextBlob(structuredText)
  const legacyKind = legacyText ? classifyTextBlob(legacyText) : null

  if (structuredText && legacyText && legacyKind && structuredKind !== legacyKind) {
    return { kind: MEDICAL_HISTORY_RECORD.NEEDS_REVIEW, source: 'structured_legacy_conflict' }
  }
  if (structuredText) {
    return { kind: structuredKind, source: 'structured' }
  }
  if (legacyText) {
    return { kind: legacyKind ?? MEDICAL_HISTORY_RECORD.NOT_RECORDED, source: 'legacy' }
  }
  return { kind: MEDICAL_HISTORY_RECORD.NOT_RECORDED, source: 'empty' }
}

export function isMedicalHistoryRecordFilter(filter) {
  const key = String(filter?.semanticKey ?? filter?.field ?? '').trim()
  return key === 'customer.medicalHistoryRecord' || key === 'medicalHistoryRecord'
}