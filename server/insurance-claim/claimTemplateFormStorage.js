/**
 * 청구 템플릿 폼 저장 규칙 (src/features/insurance-claim/utils/claimTemplateFormFields.ts SSOT 미러).
 */

const GROUP_PREFIXES = [
  { group: 'insured', prefixes: ['insured_', 'policyholder_', 'customer_', '피보험'] },
  { group: 'contractor', prefixes: ['contractor_', 'secondary_', '계약자'] },
  { group: 'claim', prefixes: ['claim_', 'accident_', 'treatment_'] },
  { group: 'payment', prefixes: ['payment_', 'account_'] },
]

const PERSON_FIELD_ALIASES = {
  name: 'name',
  ssn: 'ssn',
  resident_number: 'ssn',
  residentnumber: 'ssn',
  phone: 'phone',
  address: 'address',
  job: 'job',
  occupation: 'job',
}

function snakeToCamel(key) {
  return key.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase())
}

function camelToSnake(key) {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
}

function personFieldKey(fieldName) {
  const normalized = String(fieldName ?? '').trim().toLowerCase()
  if (!normalized) return null
  return (
    PERSON_FIELD_ALIASES[normalized] ??
    PERSON_FIELD_ALIASES[camelToSnake(normalized)] ??
    null
  )
}

function isContractorSameField(fieldKey, fieldName) {
  const key = String(fieldKey ?? '').toLowerCase()
  const name = String(fieldName ?? '').toLowerCase()
  return key.includes('same') || name.includes('same') || key.includes('동일') || name.includes('동일')
}

export function resolveFieldGroup(fieldKey) {
  const key = String(fieldKey ?? '')
  for (const { group, prefixes } of GROUP_PREFIXES) {
    const prefix = prefixes.find((item) => key.startsWith(item))
    if (prefix) {
      return { group, field: key.slice(prefix.length) }
    }
  }
  return { group: 'claim', field: key }
}

export function claimDataKeyFromFieldKey(fieldKey) {
  const { field } = resolveFieldGroup(fieldKey)
  return snakeToCamel(field)
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 * @param {string} rawValue
 * @param {{
 *   insured: Record<string, string>,
 *   contractor: Record<string, string>,
 *   contractorSameAsInsured: boolean,
 *   claimData: Record<string, string>,
 *   paymentData: Record<string, string>,
 * }} state
 */
export function applyTemplateFieldValueToState(field, rawValue, state) {
  const fieldKey = String(field.fieldKey ?? '').trim()
  const value = String(rawValue ?? '')
  const { group, field: fieldName } = resolveFieldGroup(fieldKey)
  const mapping = field.dataMapping ?? {}

  if (fieldKey.startsWith('consent_') && /written_date/i.test(fieldKey)) {
    const dataKey = snakeToCamel(fieldKey.replace(/^consent_/, ''))
    return {
      ...state,
      claimData: {
        ...state.claimData,
        [fieldKey]: value,
        [dataKey]: value,
        consentP4WrittenDate: value,
      },
    }
  }

  if (mapping.dataSourceType === 'customer' && mapping.customerFieldKey) {
    const personKey = personFieldKey(String(mapping.customerFieldKey))
    if (!personKey) {
      return { ...state }
    }
    if (mapping.useSecondaryCustomer === true) {
      return {
        ...state,
        contractor: { ...state.contractor, [personKey]: value },
        contractorSameAsInsured: false,
      }
    }
    const nextInsured = { ...state.insured, [personKey]: value }
    const next = { ...state, insured: nextInsured }
    if (state.contractorSameAsInsured) {
      next.contractor = { ...nextInsured }
    }
    return next
  }

  if (group === 'insured') {
    const personKey = personFieldKey(fieldName)
    if (!personKey) return { ...state }
    const nextInsured = { ...state.insured, [personKey]: value }
    const next = { ...state, insured: nextInsured }
    if (state.contractorSameAsInsured) {
      next.contractor = { ...nextInsured }
    }
    return next
  }

  if (group === 'contractor') {
    const personKey = personFieldKey(fieldName)
    if (!personKey) return { ...state }
    return {
      ...state,
      contractor: { ...state.contractor, [personKey]: value },
      contractorSameAsInsured: false,
    }
  }

  if (group === 'claim') {
    if (isContractorSameField(fieldKey, fieldName)) {
      const same = value === 'yes' || value === 'true' || value === '1' || value === '예'
      const next = { ...state, contractorSameAsInsured: same }
      if (same) {
        next.contractor = { ...state.insured }
      }
      return next
    }
    const dataKey = snakeToCamel(fieldName)
    return {
      ...state,
      claimData: { ...state.claimData, [dataKey]: value, [fieldName]: value },
    }
  }

  if (group === 'payment') {
    const dataKey = snakeToCamel(fieldName)
    return {
      ...state,
      paymentData: { ...state.paymentData, [dataKey]: value, [fieldName]: value },
    }
  }

  const dataKey = snakeToCamel(fieldName)
  return {
    ...state,
    claimData: { ...state.claimData, [dataKey]: value, [fieldName]: value },
  }
}

export function emptyClaimTemplateFormState() {
  return {
    insured: { name: '', ssn: '', phone: '', address: '', job: '' },
    contractor: { name: '', ssn: '', phone: '', address: '', job: '' },
    contractorSameAsInsured: false,
    claimData: {},
    paymentData: {},
  }
}