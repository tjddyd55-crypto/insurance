import assert from 'node:assert/strict'
import test from 'node:test'
import { createHmac } from 'node:crypto'
import {
  computeSignedContentHash,
  resolveEffectiveRequestData,
} from './claimCaseService.js'
import { buildSignatureStatusForRequest } from './claimSignatureState.js'
import {
  buildInsuranceClaimStampPayload,
  loadInsuranceClaimSignaturePngs,
} from './buildInsuranceClaimStampPayload.js'
import { resolveInsuranceClaimFieldValues } from './claimFieldValueResolver.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import {
  insuredSignatureProxyUsesGuardian,
  isContractorConfirmedAsGuardian,
  isInsuredMinorAtKstToday,
  isSamePersonIdentity,
  personRecordForSignerVerification,
  publicSignerRoleLabelForLink,
  requiredSignersForRequest,
  signatureRolesInForm,
} from './claimSignerRoles.js'

const KST_NOW = new Date('2026-12-08T00:00:00+09:00')
const MINOR = { name: '아이', ssn: '150101-3234567', birthDate: '20150101' }
const MOTHER = {
  name: '어머니',
  ssn: '800101-2234567',
  phone: '010-1111-2222',
  relationToInsured: '모',
}
const FATHER = {
  name: '아버지',
  ssn: '750101-1234567',
  phone: '010-3333-4444',
  relationToInsured: '부',
}

function minorCommon(overrides = {}) {
  return {
    insured: { ...MINOR },
    contractorMode: 'different',
    contractor: { ...MOTHER },
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardian2: null,
    guardianMode: 'contractor',
    guardianConfirmedAsContractor: false,
    claimant: null,
    claimData: {},
    paymentData: {},
    ...overrides,
  }
}

function personKeyForRole(common, effective, role, caseId = 1, secret = 'test-secret') {
  const person = personRecordForSignerVerification(common, role, new Set(), {}, effective)
  const identity = [caseId, role, person?.name, person?.ssn, person?.birthDate, person?.phone]
  return createHmac('sha256', secret).update(JSON.stringify(identity)).digest('hex')
}

test('1) 성인 피보험자 + 계약자 동일 — guardian 누수 없음', () => {
  const common = {
    insured: { name: '성인', ssn: '880101-1234567', birthDate: '19880101' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
  }
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot, null)
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_guardian', label: '' }]
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  assert.equal(signers.some((s) => s.role === 'guardian'), false)
})

test('2) 성인 피보험자 + 계약자 다름', () => {
  const common = {
    insured: { name: '성인', ssn: '880101-1234567', birthDate: '19880101' },
    contractorMode: 'different',
    contractor: { name: '계약자', ssn: '770101-1234567' },
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
  }
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot, null)
  const signers = requiredSignersForRequest(
    common,
    {},
    effective,
    [
      { fieldType: 'signature', fieldKey: 'signature_insured', label: '' },
      { fieldType: 'signature', fieldKey: 'signature_contractor', label: '' },
    ],
    [],
  )
  assert.deepEqual(signers.map((s) => s.role), ['insured', 'contractor'])
})

test('3) 미성년 + 계약자 동일 — 피보험자 guardian fallback 금지', () => {
  const common = {
    insured: { ...MINOR },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
  }
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot, null)
  const signers = requiredSignersForRequest(
    common,
    {},
    effective,
    [{ fieldType: 'signature', fieldKey: 'signature_guardian', label: '' }],
    [],
  )
  assert.equal(signers[0]?.missingSigner, true)
})

test('4) 미성년 + 어머니 계약자 미확인 — auto confirm 없음', () => {
  const common = minorCommon()
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot, null)
  const signers = requiredSignersForRequest(
    common,
    {},
    effective,
    [{ fieldType: 'signature', fieldKey: 'signature_guardian', label: '' }],
    [],
  )
  assert.equal(signers[0].missingSigner, true)
  assert.equal(isContractorConfirmedAsGuardian(common, {}, effective), false)
})

test('5) 미성년 + 어머니 계약자 확인 — unified contractor·guardian', () => {
  const common = minorCommon({ guardianConfirmedAsContractor: true })
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot?.name, '어머니')
  const fields = [
    { fieldType: 'signature', fieldKey: 'signature_insured', label: '' },
    { fieldType: 'signature', fieldKey: 'signature_guardian', label: '' },
  ]
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  const guardian = signers.find((s) => s.role === 'guardian')
  const contractor = signers.find((s) => s.role === 'contractor')
  const insured = signers.find((s) => s.role === 'insured')
  assert.equal(insured?.personName, '아이')
  assert.equal(guardian?.personName, '어머니')
  assert.equal(guardian?.unifiedWithRole, 'contractor')
  assert.equal(contractor?.personName, '어머니')
})

test('6) 미성년 + 아버지 계약자 확인', () => {
  const common = minorCommon({
    contractor: { ...FATHER },
    guardianConfirmedAsContractor: true,
  })
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot?.name, '아버지')
  assert.equal(effective.guardianSnapshot?.relationToInsured, '부')
})

test('7) 미성년 + custom guardian — unified 없음', () => {
  const common = minorCommon({
    guardianMode: 'custom',
    guardian: { name: '삼촌', ssn: '790101-1234567', relationToInsured: '삼촌' },
    guardianConfirmedAsContractor: true,
  })
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot?.name, '삼촌')
  const signers = requiredSignersForRequest(
    common,
    {},
    effective,
    [{ fieldType: 'signature', fieldKey: 'signature_guardian', label: '' }],
    [],
  )
  assert.equal(signers[0].unifiedWithRole, undefined)
  assert.equal(isContractorConfirmedAsGuardian(common, {}, effective), false)
})

test('8) 미성년 + guardian2·joint_custody 분리', () => {
  const common = minorCommon({
    guardianConfirmedAsContractor: true,
    guardian2: { name: '공동친권자', ssn: '810101-1234567' },
  })
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [
    { fieldType: 'signature', fieldKey: 'signature_guardian', label: '' },
    { fieldType: 'signature', fieldKey: 'signature_guardian_2', label: '' },
    { fieldType: 'signature', fieldKey: 'signature_joint_custody', label: '' },
  ]
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  const joint = signers.find((s) => s.role === 'joint_custody')
  const g2 = signers.find((s) => s.role === 'guardian2')
  assert.equal(joint?.unifiedWithRole, undefined)
  assert.equal(g2?.unifiedWithRole, undefined)
})

test('9) 계약자 변경 시 contentHash·personKey 변경', () => {
  const base = minorCommon({ guardianConfirmedAsContractor: true })
  const effectiveA = resolveEffectiveRequestData(base, {})
  const effectiveB = resolveEffectiveRequestData(
    { ...base, contractor: { ...FATHER } },
    {},
  )
  const hashA = computeSignedContentHash(effectiveA, 1, [1])
  const hashB = computeSignedContentHash(effectiveB, 1, [1])
  assert.notEqual(hashA, hashB)
  const keyA = personKeyForRole(base, effectiveA, 'guardian')
  const keyB = personKeyForRole({ ...base, contractor: { ...FATHER } }, effectiveB, 'guardian')
  assert.notEqual(keyA, keyB)
})

test('10) 나이 경계 — 19세 당일 성인, 하루 전 미성년, 정보 없음 성인', () => {
  const nineteenthBirthday = new Date('2026-12-08T00:00:00+09:00')
  assert.equal(isInsuredMinorAtKstToday('', '20071208', nineteenthBirthday), false)
  const dayBeforeNineteenth = new Date('2026-12-07T00:00:00+09:00')
  assert.equal(isInsuredMinorAtKstToday('', '20071208', dayBeforeNineteenth), true)
  assert.equal(isInsuredMinorAtKstToday('', '', KST_NOW), false)
})

test('11) insuredSignature이 guardian 서명란에 스탬프되지 않음', async () => {
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_guardian', label: '' }]
  const signatures = {
    insuredSignature: { inlinePngBase64: Buffer.from('insured-only').toString('base64') },
  }
  const mapped = await loadInsuranceClaimSignaturePngs(fields, signatures, null)
  assert.equal(mapped.signature_guardian, undefined)
})

test('12) claimFieldValueResolver — guardian 필드 성인/미성년', () => {
  const minorEffective = resolveEffectiveRequestData(minorCommon({ guardianConfirmedAsContractor: true }), {})
  const minorValues = resolveInsuranceClaimFieldValues(
    [
      { fieldKey: 'guardian_name', fieldType: 'text', dataMapping: {} },
      { fieldKey: 'guardian_ssn', fieldType: 'text', dataMapping: {} },
      { fieldKey: 'guardian_phone', fieldType: 'text', dataMapping: {} },
      { fieldKey: 'guardian_relation', fieldType: 'text', dataMapping: {} },
    ],
  {
    ...minorEffective,
    claimData: {},
  },
    { documentType: 'claim_form' },
  )
  assert.equal(minorValues.guardian_name, '어머니')
  assert.ok(minorValues.guardian_ssn.includes('800101'))
  assert.equal(minorValues.guardian_phone, '010-1111-2222')
  assert.equal(minorValues.guardian_relation, '모')

  const adultEffective = resolveEffectiveRequestData({
    insured: { name: '성인', ssn: '880101-1234567', birthDate: '19880101' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    claimData: {},
    paymentData: {},
  }, {})
  const adultValues = resolveInsuranceClaimFieldValues(
    [{ fieldKey: 'guardian_name', fieldType: 'text', dataMapping: {} }],
    { ...adultEffective, claimData: {} },
    { documentType: 'claim_form' },
  )
  assert.equal(adultValues.guardian_name, '')
})

test('미성년·법정대리인 서명란 없음 — 피보험자 서명은 법정대리인 대행', () => {
  const common = minorCommon({
    guardianMode: 'custom',
    guardian: { name: '어머니', ssn: '800101-2234567' },
    guardianConfirmedAsContractor: false,
  })
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured', label: '' }]
  const rolesInForm = signatureRolesInForm(fields, [])
  assert.equal(insuredSignatureProxyUsesGuardian(common, rolesInForm), true)
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  assert.equal(signers.length, 1)
  assert.equal(signers[0].role, 'insured')
  assert.equal(signers[0].label, '피보험자(법정대리인 서명)')
  assert.equal(signers[0].personName, '어머니')
  assert.equal(signers[0].signedBy, 'guardian')
  assert.equal(
    personRecordForSignerVerification(common, 'insured', rolesInForm, {}, effective)?.name,
    '어머니',
  )
  assert.equal(publicSignerRoleLabelForLink(common, 'insured', rolesInForm), '피보험자(법정대리인 서명)')
})

test('미성년이어도 법정대리인 서명란이 있으면 피보험자 서명 대행을 쓰지 않는다', () => {
  const common = {
    insured: { name: '아이', birthDate: '20150101', ssn: '' },
    guardian: { name: '어머니', ssn: '8001011' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
  }
  const fields = [
    { fieldType: 'signature', fieldKey: 'signature_insured', label: '' },
    { fieldType: 'signature', fieldKey: 'signature_guardian', label: '' },
  ]
  const rolesInForm = signatureRolesInForm(fields, [])
  assert.equal(insuredSignatureProxyUsesGuardian(common, rolesInForm), false)
})

test('법정대리인 정보 없음 — signature-status missingSigner', () => {
  const common = {
    insured: { name: '아이', birthDate: '20150101', ssn: '' },
    guardian: null,
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured', label: '' }]
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  assert.equal(signers[0].missingSigner, true)
  const status = buildSignatureStatusForRequest(common, {}, effective, fields, [], {}, 'hash')
  assert.equal(status[0].missingSigner, true)
  assert.equal(status[0].state, 'missing')
})

test('isSamePersonIdentity — 미성년 자기 자신 guardian 방지', () => {
  const insured = { name: '아이', ssn: '150101-3234567' }
  assert.equal(isSamePersonIdentity(insured, insured), true)
  assert.equal(isSamePersonIdentity({ name: '아이' }, { name: '아이', ssn: '' }), true)
})

const ERROR3_KST_NOW = new Date('2026-12-08T00:00:00+09:00')
const CHILD_A = { name: '박자녀', ssn: '150101-3234567', birthDate: '20150101' }
const MOTHER_B = {
  name: '김어머니',
  ssn: '800101-2234567',
  phone: '010-1111-2222',
  relationToInsured: '모',
}
const ADULT_KIM = { name: '김성인', ssn: '880101-1234567', birthDate: '19880101' }

function error3MinorCommon(overrides = {}) {
  return {
    insured: { ...CHILD_A },
    contractorMode: 'different',
    contractor: { ...MOTHER_B },
    beneficiaryMode: 'contractor',
    beneficiary: {},
    guardian: null,
    guardian2: null,
    guardianMode: 'contractor',
    guardianConfirmedAsContractor: true,
    claimant: null,
    claimData: {},
    paymentData: {},
    ...overrides,
  }
}

function error3SignaturePayload(prefix) {
  return {
    insuredSignature: {
      inlinePngBase64: Buffer.from(`${prefix}-insured`).toString('base64'),
    },
    guardianSignature: {
      inlinePngBase64: Buffer.from(`${prefix}-guardian`).toString('base64'),
    },
    contractorSignature: {
      inlinePngBase64: Buffer.from(`${prefix}-contractor`).toString('base64'),
    },
    beneficiarySignature: {
      inlinePngBase64: Buffer.from(`${prefix}-beneficiary`).toString('base64'),
    },
  }
}

async function loadPresetFieldSubset(presetId, keys) {
  const preset = await loadClaimFieldPresetById(presetId)
  const set = new Set(keys)
  return normalizePresetFields(preset.fields).filter((f) => set.has(String(f.fieldKey ?? '')))
}

test('Error③ 흥국생명 claim_form — 단일 서명란 미성년/성인', async () => {
  const fields = await loadPresetFieldSubset('heungkuk-life.claim_form.v1', [
    'signature_insured',
    'claim_applicant_name',
    'insured_name',
  ])

  const minorCommon = error3MinorCommon()
  const minorEffective = resolveEffectiveRequestData(minorCommon, {})
  const minorRequest = {
    ...minorEffective,
    claimData: {},
    _caseCommon: minorCommon,
    signatureData: error3SignaturePayload('heungkuk-minor'),
  }
  const minorPayload = await buildInsuranceClaimStampPayload(fields, minorRequest, 'claim_form')
  assert.equal(minorPayload.values.claim_applicant_name, '김어머니')
  assert.equal(minorPayload.values.insured_name, '박자녀')
  assert.equal(minorPayload.signaturePngByFieldKey.signature_insured.toString(), 'heungkuk-minor-guardian')

  const adultCommon = {
    insured: { ...ADULT_KIM },
    contractorMode: 'different',
    contractor: { ...MOTHER_B },
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardianMode: 'contractor',
    guardianConfirmedAsContractor: true,
    claimant: null,
    claimData: {},
    paymentData: {},
  }
  const adultEffective = resolveEffectiveRequestData(adultCommon, {})
  const adultRequest = {
    ...adultEffective,
    claimData: {},
    _caseCommon: adultCommon,
    signatureData: error3SignaturePayload('heungkuk-adult'),
  }
  const adultPayload = await buildInsuranceClaimStampPayload(fields, adultRequest, 'claim_form')
  assert.equal(adultPayload.values.claim_applicant_name, '김성인')
  assert.equal(adultPayload.signaturePngByFieldKey.signature_insured.toString(), 'heungkuk-adult-insured')
})

test('Error③ 삼성화재 claim_form — 3행 수익자·법정대리인', async () => {
  const fields = await loadPresetFieldSubset('samsung-fire.claim_form.v1', [
    'insured_name',
    'claim_guardian_name',
    'claim_applicant_name',
    'signature_insured',
    'signature_beneficiary',
  ])
  const resolveOpts = { documentType: 'claim_form', now: ERROR3_KST_NOW }

  const minorCommon = error3MinorCommon()
  const minorEffective = resolveEffectiveRequestData(minorCommon, {})
  const minorValues = resolveInsuranceClaimFieldValues(
    fields,
    { ...minorEffective, claimData: {} },
    resolveOpts,
  )
  assert.equal(minorValues.insured_name, '박자녀')
  assert.equal(minorValues.claim_guardian_name, '김어머니')
  assert.equal(minorValues.claim_applicant_name, '김어머니')

  const minorRequest = {
    ...minorEffective,
    claimData: {},
    _caseCommon: minorCommon,
    signatureData: error3SignaturePayload('samsung-minor'),
  }
  const minorSig = await buildInsuranceClaimStampPayload(
    fields.filter((f) => f.fieldType === 'signature'),
    minorRequest,
    'claim_form',
  )
  assert.equal(minorSig.signaturePngByFieldKey.signature_beneficiary.toString(), 'samsung-minor-contractor')

  const adultCommon = {
    insured: { ...ADULT_KIM },
    contractorMode: 'different',
    contractor: { ...MOTHER_B },
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardianMode: 'contractor',
    guardianConfirmedAsContractor: true,
    claimant: null,
    claimData: {},
    paymentData: {},
  }
  const adultEffective = resolveEffectiveRequestData(adultCommon, {})
  const adultValues = resolveInsuranceClaimFieldValues(
    fields,
    { ...adultEffective, claimData: {} },
    resolveOpts,
  )
  assert.equal(adultValues.insured_name, '김성인')
  assert.equal(adultValues.claim_guardian_name, '')
  assert.equal(adultValues.claim_applicant_name, '김성인')
})