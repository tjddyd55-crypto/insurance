/**
 * 동의서 checkbox — 선택형(agree/disagree) 필드는 항상 동의 칸만 체크; 레거시는 호출부에서 별도 처리.
 */
import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'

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

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 * @param {object} placement
 */
export function isDisagreeConsentPlacement(field, placement) {
  const cv = placementCheckedValue(placement)
  if (cv) {
    const lower = String(cv).trim().toLowerCase()
    if (lower === 'disagree' || /미동의|동의하지/.test(String(cv))) {
      return true
    }
  }
  const key = String(field.fieldKey ?? '')
  const label = String(field.label ?? '')
  if (/disagree|미동의|동의하지/i.test(`${key} ${label}`)) {
    return true
  }
  return false
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 * @param {Record<string, string>} values
 * @param {object} [_request]
 */
export function resolveConsentCheckboxValues(fields, values, _request) {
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

    const agreePlacement = placements.find((placement) => placementCheckedValue(placement) === 'agree')
    if (agreePlacement) {
      const checkedValue = placementCheckedValue(agreePlacement)
      out[key] =
        checkedValue != null && String(checkedValue).trim() !== '' ? String(checkedValue).trim() : 'agree'
      continue
    }

    const eligible = placements.filter((placement) => !isDisagreeConsentPlacement(field, placement))
    if (eligible.length === 1) {
      const checkedValue = placementCheckedValue(eligible[0])
      out[key] =
        checkedValue != null && String(checkedValue).trim() !== '' ? String(checkedValue).trim() : 'agree'
    }
  }
  return out
}