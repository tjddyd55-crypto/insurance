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

function digitsOnlySsn(value) {
  return text(value).replace(/\D/g, '')
}

/**
 * 동일 인물 여부 — 미성년 피보험자가 자신의 법정대리인으로 취급되는 것을 방지한다.
 *
 * @param {object|null|undefined} a
 * @param {object|null|undefined} b
 */
export function isSamePersonIdentity(a, b) {
  if (!a || !b) return false
  const nameA = text(a.name)
  const nameB = text(b.name)
  if (!nameA || !nameB) return false
  const ssnA = digitsOnlySsn(a.ssn)
  const ssnB = digitsOnlySsn(b.ssn)
  if (ssnA && ssnB) return nameA === nameB && ssnA === ssnB
  return nameA === nameB
}

/**
 * @param {object} common
 * @param {object} [overrides]
 * @param {object} [effective]
 */
export function isContractorConfirmedAsGuardian(common, overrides, effective) {
  if (!isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate)) {
    return false
  }
  const contractorMode = overrides?.contractorMode ?? common?.contractorMode ?? 'same'
  if (contractorMode !== 'different') return false
  const guardianMode = common?.guardianMode ?? 'contractor'
  if (guardianMode === 'custom') return false
  if (common?.guardianConfirmedAsContractor !== true) return false
  const guardianName = text(effective?.guardianSnapshot?.name)
  if (!guardianName) return false
  return !isSamePersonIdentity(effective?.guardianSnapshot, common?.insured)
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
 * 주민번호 7번째 자리(세기 코드)로 출생일을 복원한다. 6자리만 있으면 inferBirthDateFromYymmdd에 위임.
 *
 * @param {string} ssn
 * @param {string} [birthDate]
 * @param {Date} [now]
 * @returns {string} YYYY-MM-DD or ''
 */
export function birthIsoFromSsnAndBirthDate(ssn, birthDate, now = new Date()) {
  const birthDigits = text(birthDate).replace(/\D/g, '')
  if (birthDigits.length === 8) {
    return `${birthDigits.slice(0, 4)}-${birthDigits.slice(4, 6)}-${birthDigits.slice(6, 8)}`
  }
  const ssnDigits = text(ssn).replace(/\D/g, '')
  if (ssnDigits.length >= 7) {
    const yymmdd = ssnDigits.slice(0, 6)
    const yy = Number(yymmdd.slice(0, 2))
    const mm = yymmdd.slice(2, 4)
    const dd = yymmdd.slice(4, 6)
    if (!mm || !dd || !Number.isFinite(yy)) return ''
    const centuryCode = Number(ssnDigits[6])
    let year
    if ([3, 4, 7, 8].includes(centuryCode)) year = 2000 + yy
    else if ([1, 2, 5, 6].includes(centuryCode)) year = 1900 + yy
    else if ([9, 0].includes(centuryCode)) year = 1800 + yy
    else return inferBirthDateFromYymmdd(yymmdd, now) ?? ''
    return `${year}-${mm}-${dd}`
  }
  const yymmdd = birthYymmddFromPerson(ssn, birthDate)
  if (yymmdd.length !== 6) return ''
  return inferBirthDateFromYymmdd(yymmdd, now) ?? ''
}

/**
 * @param {string} ssn
 * @param {string} [birthDate]
 * @param {Date} [now]
 */
export function isInsuredMinorAtKstToday(ssn, birthDate, now = new Date()) {
  const iso = birthIsoFromSsnAndBirthDate(ssn, birthDate, now)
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

/**
 * @param {object[]} claimFields
 * @param {object[]} consentFields
 */
export function signatureRolesInForm(claimFields, consentFields) {
  return collectSignatureRolesFromFields([...(claimFields ?? []), ...(consentFields ?? [])])
}

function isMinorInsuredCase(common) {
  return isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate)
}

/**
 * 미성년 피보험자·양식에 법정대리인 서명란이 없을 때 피보험자 서명을 법정대리인이 대행한다.
 *
 * @param {object} common
 * @param {Set<ClaimSignerRole>} rolesInForm
 */
export function insuredSignatureProxyUsesGuardian(common, rolesInForm) {
  return isMinorInsuredCase(common) && !rolesInForm.has('guardian')
}

/**
 * @param {object} common
 * @param {ClaimSignerRole} signerRole
 * @param {Set<ClaimSignerRole>} [rolesInForm]
 */
export function personRecordForSignerVerification(
  common,
  signerRole,
  rolesInForm = new Set(),
  overrides = {},
  effective = null,
) {
  const guardianRecord = () => {
    if (text(effective?.guardianSnapshot?.name)) {
      return effective.guardianSnapshot
    }
    if (isContractorConfirmedAsGuardian(common, overrides, effective)) {
      return common?.contractor ?? null
    }
    if (common?.guardian && !isSamePersonIdentity(common.guardian, common.insured)) {
      return common.guardian
    }
    return null
  }

  if (signerRole === 'insured' && insuredSignatureProxyUsesGuardian(common, rolesInForm)) {
    return guardianRecord()
  }
  if (signerRole === 'insured') return common?.insured
  if (signerRole === 'contractor') return common?.contractor
  if (signerRole === 'beneficiary') return common?.beneficiary
  if (signerRole === 'guardian') return guardianRecord()
  if (signerRole === 'guardian2') return common?.guardian2
  if (signerRole === 'joint_custody') return common?.guardian2
  if (signerRole === 'delegate') return common?.claimant
  return common?.insured
}

function buildInsuredSignerEntry(common, overrides, effectiveData, rolesInForm) {
  const guardianName = text(effectiveData?.guardianSnapshot?.name)
  const unified = isContractorConfirmedAsGuardian(common, overrides, effectiveData)
  if (insuredSignatureProxyUsesGuardian(common, rolesInForm)) {
    return {
      role: /** @type {const} */ ('insured'),
      label: '피보험자(법정대리인 서명)',
      personName: guardianName,
      signedBy: /** @type {const} */ ('guardian'),
      missingSigner: !guardianName,
      ...(unified ? { unifiedWithRole: /** @type {const} */ ('contractor') } : {}),
    }
  }
  return {
    role: /** @type {const} */ ('insured'),
    label: ROLE_LABELS.insured,
    personName: personNameFromCommon(common, 'insured', overrides, effectiveData),
  }
}

function personNameFromCommon(common, role, overrides, effective) {
  if (role === 'insured') return text(effective?.insuredSnapshot?.name ?? common?.insured?.name)
  if (role === 'contractor') {
    return text(effective?.contractorSnapshot?.name ?? common?.contractor?.name)
  }
  if (role === 'beneficiary') {
    return text(effective?.beneficiarySnapshot?.name ?? common?.beneficiary?.name)
  }
  if (role === 'guardian') {
    const fromEffective = text(effective?.guardianSnapshot?.name)
    if (fromEffective) return fromEffective
    if (!isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate)) {
      const legacy = text(common?.guardian?.name)
      if (legacy && !isSamePersonIdentity(common.guardian, common.insured)) return legacy
    }
    return ''
  }
  if (role === 'guardian2') return text(common?.guardian2?.name)
  if (role === 'joint_custody') return text(common?.guardian2?.name)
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
export function requiredSignersForRequest(common, overrides, effectiveData, claimFields, consentFields, { legacy = false } = {}) {
  const allFields = [...(claimFields ?? []), ...(consentFields ?? [])]
  const templateRoles = collectSignatureRolesFromFields(allFields)
  for (const field of claimFields ?? []) {
    if (!legacy && field.fieldType === 'signature' && !signatureRoleFromFieldSpec(field)) templateRoles.add('insured')
  }
  if (!legacy && (consentFields ?? []).some(field => field.fieldType === 'signature' &&
    [null, 'insured'].includes(signatureRoleFromFieldSpec(field)))) {
    templateRoles.add('insured')
    if ((overrides?.contractorMode ?? common?.contractorMode) === 'different') templateRoles.add('contractor')
  }
  const rolesInForm = legacy ? templateRoles : new Set([...templateRoles].map(role => canonicalClaimSignerRole(common, overrides, role)))
  const contractorMode = overrides?.contractorMode ?? common?.contractorMode ?? 'same'
  const beneficiaryMode = overrides?.beneficiary?.mode ?? common?.beneficiaryMode ?? 'insured'
  const legacyBeneficiaryNeedsSignature = (beneficiaryMode === 'contractor' && contractorMode === 'different') ||
    (beneficiaryMode === 'custom' && text(common?.beneficiary?.name) !== '' &&
      text(common?.beneficiary?.name) !== text(common?.insured?.name))
  /** @type {Array<{ role: ClaimSignerRole, label: string, personName: string }>} */
  const out = []

  const minor = isInsuredMinorAtKstToday(common?.insured?.ssn, common?.insured?.birthDate)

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
    if (legacy && role === 'contractor' && contractorMode === 'same') continue
    if (legacy && role === 'beneficiary' && !legacyBeneficiaryNeedsSignature) continue
    if (role === 'guardian' && !minor && !text(common?.guardian?.name)) continue
    if (role === 'guardian2' && !text(common?.guardian2?.name)) continue
    if (role === 'joint_custody' && !text(common?.guardian2?.name)) continue
    if (role === 'delegate' && !text(common?.claimant?.name)) continue

    if (role === 'insured') {
      out.push(buildInsuredSignerEntry(common, overrides, effectiveData, rolesInForm))
      continue
    }

    const personName = personNameFromCommon(common, role, overrides, effectiveData)
    const unifiedContractorGuardian = isContractorConfirmedAsGuardian(common, overrides, effectiveData)
    out.push({
      role,
      label: ROLE_LABELS[role] ?? role,
      personName,
      missingSigner: !legacy && !personName,
      ...(role === 'guardian' && unifiedContractorGuardian
        ? { unifiedWithRole: /** @type {const} */ ('contractor') }
        : {}),
    })
  }

  if (rolesInForm.has('insured') && !out.some((s) => s.role === 'insured')) {
    out.unshift(buildInsuredSignerEntry(common, overrides, effectiveData, rolesInForm))
  }

  const contractorAsGuardian = isContractorConfirmedAsGuardian(common, overrides, effectiveData)
  if (contractorAsGuardian) {
    const needsContractorSigner =
      rolesInForm.has('guardian') || insuredSignatureProxyUsesGuardian(common, rolesInForm)
    if (needsContractorSigner && !out.some((s) => s.role === 'contractor')) {
      const contractorName = personNameFromCommon(common, 'contractor', overrides, effectiveData)
      out.push({
        role: /** @type {const} */ ('contractor'),
        label: ROLE_LABELS.contractor,
        personName: contractorName,
        missingSigner: !legacy && !contractorName,
      })
    }
  }

  return out
}

export function canonicalClaimSignerRole(common, overrides, role) {
  const contractorSame = (overrides?.contractorMode ?? common?.contractorMode ?? 'same') === 'same'
  if (role === 'contractor' && contractorSame) return 'insured'
  if (role !== 'beneficiary') return role
  const mode = overrides?.beneficiary?.mode ?? common?.beneficiaryMode ?? 'insured'
  if (mode === 'insured') return 'insured'
  if (mode === 'contractor') return contractorSame ? 'insured' : 'contractor'
  return 'beneficiary'
}

export function resolveClaimSignerPerson(common, effective, role) {
  switch (role) {
    case 'insured': return { birthDate: common?.insured?.birthDate, ...effective.insuredSnapshot }
    case 'contractor': return { birthDate: common?.contractor?.birthDate, ...effective.contractorSnapshot }
    case 'beneficiary': return { birthDate: common?.beneficiary?.birthDate, ...effective.beneficiarySnapshot }
    case 'guardian': return { birthDate: common?.guardian?.birthDate, ...effective.guardianSnapshot }
    case 'guardian2':
    case 'joint_custody': return { birthDate: common?.guardian2?.birthDate, ...effective.guardian2Snapshot }
    case 'delegate': return common?.claimant
    default: return null
  }
}

/**
 * @param {ClaimSignerRole} role
 */
export function signatureDataKeyForRole(role) {
  return `${role}Signature`
}

/**
 * 공개 서명 링크 요약에 표시할 서명자 역할 라벨.
 *
 * @param {object} common
 * @param {ClaimSignerRole} signerRole
 * @param {Set<ClaimSignerRole>} [rolesInForm]
 */
export function publicSignerRoleLabelForLink(common, signerRole, rolesInForm = new Set()) {
  if (signerRole === 'insured' && insuredSignatureProxyUsesGuardian(common, rolesInForm)) {
    return '피보험자(법정대리인 서명)'
  }
  return ROLE_LABELS[signerRole] ?? String(signerRole)
}

export { ROLE_LABELS as CLAIM_SIGNER_ROLE_LABELS }