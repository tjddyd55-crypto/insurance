/**
 * 동의서 checkbox — 실제 동의 상태가 확인될 때만 '동의함' placement 체크 (fail-closed).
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
  const candidates = [
    consentKey,
    fieldKey,
    fieldKey.replace(/^consent_/, ''),
  ].filter(Boolean)

  for (const key of candidates) {
    const fromCompany = companyFields[key]
    if (fromCompany != null && String(fromCompany).trim() !== '') {
      return fromCompany
    }
    const fromClaim = claimData[key]
    if (fromClaim != null && String(fromClaim).trim() !== '') {
      return fromClaim
    }
  }
  return null
}

function isAffirmativeConsent(raw) {
  if (raw === true || raw === 1) return true
  if (raw === false || raw === 0 || raw == null) return false
  const s = String(raw).trim().toLowerCase()
  if (!s || s === 'false' || s === 'no' || s === '0' || s === 'disagree' || s === 'n') return false
  return s === 'true' || s === 'yes' || s === 'y' || s === 'agree' || s === '동의' || s === '동의함'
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
    const key = String(field.fieldKey ?? '')
    if (!key) {
      continue
    }
    const placements = Array.isArray(field.placements) ? field.placements : []
    if (placements.length === 0) {
      continue
    }

    const consentRaw = readClaimDataConsentValue(request, field)
    const mapping = field.dataMapping ?? {}
    const requireExplicit =
      mapping.consentRequireExplicit !== false && mapping.dataSourceType !== 'manual'

    if (requireExplicit && consentRaw == null) {
      continue
    }

    if (!isAffirmativeConsent(consentRaw)) {
      continue
    }

    const agreePlacements = placements.filter((placement) => {
      const cv = placementCheckedValue(placement)
      return cv === 'agree' || cv === 'true' || cv === 'yes' || cv === '동의함'
    })
    const targets = agreePlacements.length > 0 ? agreePlacements : placements

    const checkedValues = [
      ...new Set(
        targets.map((placement) => {
          const value = placementCheckedValue(placement)
          return value != null && String(value).trim() !== '' ? String(value).trim() : 'agree'
        }),
      ),
    ]
    if (checkedValues.length === 1) {
      out[key] = checkedValues[0]
    } else if (checkedValues.length > 1) {
      out[key] = JSON.stringify(checkedValues)
    }
  }
  return out
}