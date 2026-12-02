/**
 * 동의서 checkbox — 선택형(agree/disagree) 필드만 fail-closed; 레거시는 호출부에서 별도 처리.
 */
import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'

function readClaimDataConsentValue(request, field) {
  const mapping = field.dataMapping ?? {}
  const consentKey =
    (typeof mapping.consentClaimDataKey === 'string' && mapping.consentClaimDataKey.trim()) ||
    (typeof mapping.claimDataKey === 'string' && mapping.claimDataKey.trim()) ||
    ''

  const claimData = request?.claimData ?? {}
  const companyFields =
    claimData.companySpecificFields &&
    typeof claimData.companySpecificFields === 'object' &&
    !Array.isArray(claimData.companySpecificFields)
      ? claimData.companySpecificFields
      : {}

  const fieldKey = String(field.fieldKey ?? '')
  const candidates = [consentKey, fieldKey, fieldKey.replace(/^consent_/, '')].filter(Boolean)

  function readByKey(record, key) {
    if (!record || typeof record !== 'object') return null
    const snake = key
    const camel = key.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase())
    for (const candidate of [key, snake, camel]) {
      const v = record[candidate]
      if (v != null && String(v).trim() !== '') {
        return v
      }
    }
    return null
  }

  for (const key of candidates) {
    const fromCompany = readByKey(companyFields, key)
    if (fromCompany != null) {
      return fromCompany
    }
    const fromClaim = readByKey(claimData, key)
    if (fromClaim != null) {
      return fromClaim
    }
  }
  return null
}

function isConsentChoiceField(field) {
  const mapping = field.dataMapping ?? {}
  if (mapping.consentChoice === true) {
    return true
  }
  const placements = Array.isArray(field.placements) ? field.placements : []
  const values = new Set(
    placements
      .map((p) => placementCheckedValue(p))
      .filter((v) => v != null && String(v).trim() !== ''),
  )
  return values.has('agree') && values.has('disagree')
}

function normalizeConsentChoice(raw) {
  if (raw === true || raw === 1) return 'agree'
  if (raw === false || raw === 0) return 'disagree'
  if (raw == null) return null
  const s = String(raw).trim().toLowerCase()
  if (!s) return null
  if (s === 'false' || s === 'no' || s === '0' || s === 'disagree' || s === 'n' || s === '동의하지' || s === '비동의') {
    return 'disagree'
  }
  if (s === 'true' || s === 'yes' || s === 'y' || s === 'agree' || s === '동의' || s === '동의함') {
    return 'agree'
  }
  return null
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 * @param {Record<string, string>} values
 * @param {object} request
 */
export function resolveConsentCheckboxValues(fields, values, request) {
  const out = { ...values }
  for (const field of fields) {
    if (field.fieldType !== 'checkbox') {
      continue
    }
    if (!isConsentChoiceField(field)) {
      continue
    }
    const key = String(field.fieldKey ?? '')
    if (!key) {
      continue
    }
    const placements = Array.isArray(field.placements) ? field.placements : []
    if (placements.length === 0) {
      continue
    }

    const choice = normalizeConsentChoice(readClaimDataConsentValue(request, field))
    if (choice == null) {
      continue
    }

    const matching = placements.filter((placement) => {
      const cv = placementCheckedValue(placement)
      return cv === choice
    })
    if (matching.length !== 1) {
      continue
    }
    const checkedValue = placementCheckedValue(matching[0])
    out[key] = checkedValue != null && String(checkedValue).trim() !== '' ? String(checkedValue).trim() : choice
  }
  return out
}