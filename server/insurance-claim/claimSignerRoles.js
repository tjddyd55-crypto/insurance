import { formatKstDate } from '../../shared/dateTimeKst.js'

/** @typedef {'insured'|'contractor'|'beneficiary'|'guardian'|'guardian2'|'joint_custody'|'delegate'} ClaimSignerRole */

const ROLE_LABELS = Object.freeze({
  insured: '피보험자',
  contractor: '계약자',
  beneficiary: '수익자',
  guardian: '법정대리인',
  guardian2: '법정대리인(2)',
  joint_custody: '공동친권자',
  delegate: '위임인',
})

/**
 * @param {string} fieldKey
 * @param {string} [label]
 * @returns {ClaimSignerRole|null}
 */
export function signatureRoleFromField(fieldKey, label = '') {
  const key = String(fieldKey ?? '').trim().toLowerCase()
  const lab = String(label ?? '').trim().toLowerCase()
  const hay = `${key} ${lab}`
  if (!key && !lab) return null
  if (/delegate|위임/.test(hay)) return 'delegate'
  if (/joint_custody|공동친권/.test(hay)) return 'joint_custody'
  if (/guardian_2|guardian2/.test(hay)) return 'guardian2'
  if (/guardian_1|guardian|법정|대리인/.test(hay)) return 'guardian'
  if (/signature_contractor|contractor.*signature|계약자.*서명/.test(hay)) return 'contractor'
  if (/signature_beneficiary|beneficiary.*signature|수익자.*서명/.test(hay)) return 'beneficiary'
  if (/signature_insured|insured.*signature|피보험/.test(hay)) return 'insured'
  if (key.includes('contractor')) return 'contractor'
  if (key.includes('beneficiary')) return 'beneficiary'
  if (key.includes('insured')) return 'insured'
  return null
}

/**
 * @param {{ fieldKey?: string, label?: string, fieldType?: string }} field
 * @returns {ClaimSignerRole|null}
 */
export function signatureRoleFromFieldSpec(field) {
  if (field?.fieldType !== 'signature') return null
  return signatureRoleFromField(field.fieldKey, field.label)
}

function text(value) {
  return value == null ? '' : String(value).trim()
}

/**
 * @param {string} ssn
 * @param {string} [birthDate]
 * @returns {string} yymmdd
 */
export function birthYymmddFromPerson(ssn, birthDate) {
  const bd = text(birthDate).replace(/\D/g, '')
  if (bd.length >= 8) {
    return bd.slice(2, 8)
  }
  if (bd.length === 6) {
    return bd
  }
  const digits = text(ssn).replace(/\D/g, '')
  if (digits.length >= 6) {
    return digits.slice(0, 6)
  }
  return ''
}

/**
 * @param {string} yymmdd
 * @param {Date} [now]
 */
export function inferBirthDateFromYymmdd(yymmdd, now = new Date()) {
  const yy = Number(yymmdd.slice(0, 2))
  const mm = yymmdd.slice(2, 4)
  const dd = yymmdd.slice(4, 6)
  if (!mm || !dd) return null
  const todayYmd = formatKstDate(now).replace(/-/g, '')
  const century = Number(todayYmd.slice(0, 2)) >= 30 && yy <= 30 ? 20 : 19
  if (yy <= 30 && century === 19) {
    /* born 2000+ if yy small and we're in 2030+ — refine with ssn digit 7 when available */
  }
  let year = century * 100 + yy
  const today = Number(todayYmd)
  const candidate = year * 10000 + Number(`${mm}${dd}`)
  if (candidate > today && yy > 30) {
    year -= 100
  }
  if (candidate > today && yy <= 30) {
    year = 2000 + yy
  }
  return `${year}-${mm}-${dd}`
}

/**
 * @param {string} ssn
 * @param {string} [birthDate]
 * @param {Date} [now]
 */
export function isInsuredMinorAtKstToday(ssn, birthDate, now = new Date()) {
  const digits = text(birthDate).replace(/\D/g, '')
  let iso = ''
  if (digits.length === 8) {
    iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  } else {
    const yymmdd = birthYymmddFromPerson(ssn, birthDate)
    if (yymmdd.length !== 6) return false
    iso = inferBirthDateFromYymmdd(yymmdd, now) ?? ''
  }
  if (!iso) return false
  const [y, m, d] = iso.split('-').map(Number)
  const today = formatKstDate(now)
  const [ty, tm, td] = today.split('-').map(Number)
  let age = ty - y
  if (tm < m || (tm === m && td < d)) {
    age -= 1
  }
  return age < 19
}

function collectSignatureRolesFromFields(fields) {
  /** @type {Set<ClaimSignerRole>} */
  const roles = new Set()
  for (const field of fields ?? []) {
    const role = signatureRoleFromFieldSpec(field)
    if (role) roles.add(role)
  }
  return roles
}

function personNameFromCommon(common, role, overrides, effective) {
  if (role === 'insured') return text(effective?.insuredSnapshot?.name ?? common?.insured?.name)
  if (role === 'contractor') {
    return text(effective?.contractorSnapshot?.name ?? common?.contractor?.name)
  }
  if (role === 'beneficiary') {
    return text(effective?.beneficiarySnapshot?.name ?? common?.beneficiary?.name)
  }
  if (role === 'guardian') return text(common?.guardian?.name)
  if (role === 'guardian2') return text(common?.guardian2?.name)
  if (role === 'delegate') return text(common?.claimant?.name)
  return ''
}

/**
 * @param {object} common case common_data
 * @param {object} [overrides] request company_overrides
 * @param {import('./claimCaseService.js').resolveEffectiveRequestData extends (...args: infer A) => infer R ? (common: A[0], overrides: A[1]) => R : never} effectiveData
 * @param {object[]} claimFields
 * @param {object[]} consentFields
 * @returns {Array<{ role: ClaimSignerRole, label: string, personName: string }>}
 */
export function requiredSignersForRequest(common, overrides, effectiveData, claimFields, consentFields) {
  const allFields = [...(claimFields ?? []), ...(consentFields ?? [])]
  const rolesInForm = collectSignatureRolesFromFields(allFields)
  /** @type {Array<{ role: ClaimSignerRole, label: string, personName: string }>} */
  const out = []

  const contractorMode = overrides?.contractorMode ?? common?.contractorMode ?? 'same'
  const beneficiaryMode = overrides?.beneficiary?.mode ?? common?.beneficiaryMode ?? 'insured'

  const beneficiaryCustom =
    beneficiaryMode === 'custom' &&
    text(common?.beneficiary?.name) &&
    text(common?.beneficiary?.name) !== text(common?.insured?.name)

  const beneficiaryContractor =
    beneficiaryMode === 'contractor' && contractorMode === 'different'

  const needsBeneficiarySig =
    (beneficiaryCustom || beneficiaryContractor) && rolesInForm.has('beneficiary')

  const minor =
    isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate) ||
    Boolean(common?.guardian?.name)

  const roleOrder = /** @type {ClaimSignerRole[]} */ ([
    'insured',
    'contractor',
    'beneficiary',
    'guardian',
    'guardian2',
    'joint_custody',
    'delegate',
  ])

  for (const role of roleOrder) {
    if (!rolesInForm.has(role)) continue
    if (role === 'contractor' && contractorMode === 'same') continue
    if (role === 'beneficiary' && !needsBeneficiarySig) continue
    if (role === 'guardian' && !minor && !text(common?.guardian?.name)) continue
    if (role === 'guardian2' && !text(common?.guardian2?.name)) continue
    if (role === 'joint_custody' && !text(common?.guardian2?.name)) continue
    if (role === 'delegate' && !text(common?.claimant?.name)) continue

    out.push({
      role,
      label: ROLE_LABELS[role] ?? role,
      personName: personNameFromCommon(common, role, overrides, effectiveData),
    })
  }

  if (rolesInForm.has('insured') && !out.some((s) => s.role === 'insured')) {
    out.unshift({
      role: 'insured',
      label: ROLE_LABELS.insured,
      personName: personNameFromCommon(common, 'insured', overrides, effectiveData),
    })
  }

  return out
}

/**
 * @param {ClaimSignerRole} role
 */
export function signatureDataKeyForRole(role) {
  return `${role}Signature`
}

export { ROLE_LABELS as CLAIM_SIGNER_ROLE_LABELS }