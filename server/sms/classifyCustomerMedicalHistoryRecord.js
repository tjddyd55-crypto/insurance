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

const DISEASE_MARKERS = /(?:질병|질환|진단|치료|투약|복용|수술|입원|통원|고혈압|당뇨|심장|뇌졸중|허리|디스크|갑상선|간염|결핵|천식)/
const CANCER_MARKER = /(?:^|[^\p{L}])(?:\p{L}+암)(?:[^\p{L}]|$)/u
const MEDICATION_MARKER = /(?:약)\s*(?:복용|처방|투여)/

const CONSULTATION_MARKERS = [
  /(?:상담|안내|연락|검토|예정|문의|전화|방문)/,
  /(?:보험|가입|갱신|설계|설명)/,
]

const AMBIGUOUS_HINTS = /(?:재검|검진|확인\s*필요|불명|모호|추후|미확인|의심)/

function trimNote(value) {
  return String(value ?? '').trim()
}

function splitClauses(text) {
  return String(text ?? '')
    .split(/[\n,;·/]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function compactText(text) {
  return trimNote(text).replace(/\s+/g, '')
}

function isClauseExactNotRecordedPhrase(clause) {
  const compact = compactText(clause)
  if (!compact) return true
  return NOT_RECORDED_PHRASES.some((phrase) => compact === phrase.replace(/\s+/g, ''))
}

function stripInsuranceProductTerms(text) {
  return String(text ?? '').replace(/\S*보험\S*/g, ' ')
}

function stripNegatedMedicalSegments(text) {
  let work = String(text ?? '')
  work = work.replace(
    /[^,;·\n/]*(?:병력|입원|수술|치료|투약|복용|약|진단|질환|이력)[^,;·\n/]*(?:없음|없어|없습니다|해당\s*없음)/gi,
    ' ',
  )
  work = work.replace(/병력\s*없음|병력없음|특이사항\s*없음|건강상\s*이상\s*없음/gi, ' ')
  return trimNote(work.replace(/\s+/g, ' '))
}

function textIndicatesRecorded(text) {
  const scrubbed = stripInsuranceProductTerms(text)
  if (!scrubbed) return false
  if (DISEASE_MARKERS.test(scrubbed)) return true
  if (CANCER_MARKER.test(scrubbed)) return true
  if (MEDICATION_MARKER.test(scrubbed)) return true
  return false
}

function clauseHasRecordedEvidence(clause) {
  const raw = trimNote(clause)
  if (!raw) return false
  const afterNegationStrip = stripNegatedMedicalSegments(raw)
  const candidate = afterNegationStrip || raw
  if (/없음|없어|없습니다/.test(raw) && !afterNegationStrip) {
    return false
  }
  return textIndicatesRecorded(candidate)
}

function isConsultationOnlyClause(clause) {
  const c = trimNote(clause)
  if (!c || isClauseExactNotRecordedPhrase(c) || clauseHasRecordedEvidence(c)) return false
  return CONSULTATION_MARKERS.some((re) => re.test(c))
}

function isAmbiguousClause(clause) {
  const c = trimNote(clause)
  if (!c || isClauseExactNotRecordedPhrase(c) || isConsultationOnlyClause(c)) return false
  if (clauseHasRecordedEvidence(c)) return false
  if (AMBIGUOUS_HINTS.test(c)) return true
  return c.length >= 8
}

function classifyClause(clause) {
  const c = trimNote(clause)
  if (!c) return 'neutral'
  if (clauseHasRecordedEvidence(c)) return 'recorded'
  if (isClauseExactNotRecordedPhrase(c) || isConsultationOnlyClause(c)) return 'neutral'
  const afterNeg = stripNegatedMedicalSegments(c)
  if (!afterNeg && /(?:없음|없어|없습니다)/.test(c)) return 'neutral'
  if (isAmbiguousClause(c)) return 'ambiguous'
  if (afterNeg && textIndicatesRecorded(afterNeg)) return 'recorded'
  if (afterNeg) return 'ambiguous'
  return 'neutral'
}

export function classifyTextBlob(text) {
  const trimmed = trimNote(text)
  if (!trimmed) {
    return MEDICAL_HISTORY_RECORD.NOT_RECORDED
  }

  const clauses = splitClauses(trimmed)
  const targetClauses = clauses.length ? clauses : [trimmed]
  let hasRecorded = false
  let hasAmbiguous = false
  let hasMeaningfulClause = false

  for (const clause of targetClauses) {
    const verdict = classifyClause(clause)
  if (verdict === 'recorded') {
      hasRecorded = true
      hasMeaningfulClause = true
      continue
    }
    if (verdict === 'ambiguous') {
      hasAmbiguous = true
      hasMeaningfulClause = true
      continue
    }
    if (trimNote(clause)) {
      hasMeaningfulClause = true
    }
  }

  if (hasRecorded) return MEDICAL_HISTORY_RECORD.RECORDED
  if (hasAmbiguous) return MEDICAL_HISTORY_RECORD.NEEDS_REVIEW
  if (!hasMeaningfulClause) return MEDICAL_HISTORY_RECORD.NOT_RECORDED
  return MEDICAL_HISTORY_RECORD.NOT_RECORDED
}

function structuredNotesText(notes) {
  const treatment = resolveTreatmentHistoryNote(notes, null)
  const medication = resolveMedicationHistoryNote(notes)
  return [treatment, medication].filter(Boolean).join('\n')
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