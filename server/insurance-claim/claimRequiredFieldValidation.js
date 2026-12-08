import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'

function text(value) {
  const s = value == null ? '' : String(value)
  if (s === 'false' || s === '0') return ''
  return s.trim()
}

function isCheckboxGroupSatisfied(field, values) {
  const key = String(field.fieldKey ?? '')
  const raw = values[key]
  if (raw == null || raw === '') return false
  if (Array.isArray(raw)) return raw.some((v) => text(v))
  const s = String(raw)
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s)
      return Array.isArray(arr) && arr.some((v) => text(v))
    } catch {
      return false
    }
  }
  return text(s) !== ''
}

/**
 * @param {object[]} fields
 * @param {object} requestLike insuredSnapshot etc.
 * @param {'claim_form'|'consent_form'} documentType
 * @param {'insured'|'contractor'|null} [consentTarget]
 */
export function findMissingRequiredFields(fields, requestLike, documentType, consentTarget = null) {
  const values = resolveInsuranceClaimFieldValues(fields, requestLike, { documentType, consentTarget })
  /** @type {string[]} */
  const labels = []
  for (const field of fields ?? []) {
    if (!field?.required) continue
    if (field.fieldType === 'signature') continue
    const label = String(field.label ?? field.fieldKey ?? '필수 항목')
    if (field.fieldType === 'checkbox') {
      if (!isCheckboxGroupSatisfied(field, values)) {
        labels.push(label)
      }
      continue
    }
    const key = String(field.fieldKey ?? '')
    if (!text(values[key])) {
      labels.push(label)
    }
  }
  return labels
}