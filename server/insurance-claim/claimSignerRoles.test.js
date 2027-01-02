import assert from 'node:assert/strict'
import test from 'node:test'
import {
  personRecordForSignerVerification,
  requiredSignersForRequest,
  signatureRoleFromField,
  signatureRoleFromFieldSpec,
  isInsuredMinorAtKstToday,
} from './claimSignerRoles.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'

test('signatureRoleFromField maps preset keys', () => {
  assert.equal(signatureRoleFromField('signature_insured', ''), 'insured')
  assert.equal(signatureRoleFromField('consent_p3_signature_guardian_2', ''), 'guardian2')
  assert.equal(signatureRoleFromField('consent_p1_signature_joint_custody', ''), 'joint_custody')
  assert.equal(signatureRoleFromField('consent_p2_signature_delegate', '위임'), 'delegate')
})

test('signatureRoleFromFieldSpec ignores non-signature', () => {
  assert.equal(signatureRoleFromFieldSpec({ fieldType: 'text', fieldKey: 'signature_insured' }), null)
})

test('requiredSignersForRequest includes insured when signature field exists', () => {
  const common = {
    insured: { name: '홍길동', ssn: '9001011', birthDate: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardian2: null,
    claimant: null,
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured', label: 'signature_insured' }]
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  assert.equal(signers.length, 1)
  assert.equal(signers[0].role, 'insured')
})

test('requiredSignersForRequest adds contractor when different', () => {
  const common = {
    insured: { name: '아', ssn: '', birthDate: '' },
    contractorMode: 'different',
    contractor: { name: '부' },
    beneficiaryMode: 'insured',
    beneficiary: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [
    { fieldType: 'signature', fieldKey: 'signature_insured', label: '' },
    { fieldType: 'signature', fieldKey: 'signature_contractor', label: '' },
  ]
  const signers = requiredSignersForRequest(common, {}, effective, fields, [])
  assert.deepEqual(
    signers.map((s) => s.role).sort(),
    ['contractor', 'insured'],
  )
})

test('requiredSignersForRequest joint_custody uses guardian2 name and is not missingSigner', () => {
  const common = {
    insured: { name: '미성년', ssn: '1501011', birthDate: '20150101' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: { name: '친권자1' },
    guardian2: { name: '공동친권자', ssn: '8001011', birthDate: '19800101' },
    claimant: null,
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [
    { fieldType: 'signature', fieldKey: 'consent_p1_signature_guardian_1', label: '' },
    { fieldType: 'signature', fieldKey: 'consent_p1_signature_joint_custody', label: '' },
  ]
  const signers = requiredSignersForRequest(common, {}, effective, [], fields)
  const joint = signers.find((s) => s.role === 'joint_custody')
  assert.ok(joint, 'joint_custody signer included when form has joint_custody field')
  assert.equal(joint.personName, '공동친권자')
  assert.notEqual(joint.missingSigner, true)
})

test('personRecordForSignerVerification joint_custody uses guardian2 not insured', () => {
  const common = {
    insured: { name: '미성년', ssn: '1501011', birthDate: '20150101' },
    guardian: { name: '친권자1', ssn: '7001011', birthDate: '19700101' },
    guardian2: { name: '공동친권자', ssn: '8001011', birthDate: '19800101' },
  }
  const person = personRecordForSignerVerification(common, 'joint_custody', new Set())
  assert.equal(person?.name, '공동친권자')
  assert.equal(person?.ssn, '8001011')
  assert.notEqual(person?.name, common.insured.name)
})

test('requiredSignersForRequest omits joint_custody when guardian2 name missing', () => {
  const common = {
    insured: { name: '미성년', birthDate: '20150101', ssn: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: { name: '친권자1' },
    guardian2: null,
    claimant: null,
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [{ fieldType: 'signature', fieldKey: 'consent_p1_signature_joint_custody', label: '' }]
  const signers = requiredSignersForRequest(common, {}, effective, [], fields)
  assert.equal(signers.some((s) => s.role === 'joint_custody'), false)
})

test('isInsuredMinorAtKstToday uses KST age boundary', () => {
  const now = new Date('2026-12-08T00:00:00+09:00')
  assert.equal(isInsuredMinorAtKstToday('', '20000101', now), false)
  assert.equal(isInsuredMinorAtKstToday('', '20150101', now), true)
})

test('isInsuredMinorAtKstToday uses ssn century digit when birthDate absent', () => {
  const now = new Date('2026-12-08T00:00:00+09:00')
  assert.equal(isInsuredMinorAtKstToday('150101-3234567', '', now), true)
})

test('resolveEffectiveRequestData does not auto-fill guardianSnapshot without explicit confirmation', () => {
  const now = new Date('2026-12-08T00:00:00+09:00')
  assert.equal(isInsuredMinorAtKstToday('150101-3234567', '', now), true)
  const common = {
    insured: { name: '미성년', ssn: '150101-3234567', birthDate: '' },
    contractorMode: 'different',
    contractor: { name: '부모', ssn: '800101-1234567', phone: '010-1111-2222', relationToInsured: '부' },
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: null,
    guardianConfirmedAsContractor: false,
    claimData: {},
    paymentData: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  assert.equal(effective.guardianSnapshot, null)
  const confirmed = resolveEffectiveRequestData({
    ...common,
    guardianConfirmedAsContractor: true,
  }, {})
  assert.equal(confirmed.guardianSnapshot?.name, '부모')
  assert.equal(confirmed.guardianSnapshot?.relationToInsured, '부')
})
test('shared customer roles use a single signer and distinct consent copies require the appropriate signer', () => {
  const insured = { name: '테스트 피보험자', ssn: '8001011000000' }
  const contractor = { name: '테스트 계약자', ssn: '8001011000001' }
  const beneficiary = { name: '테스트 수익자', ssn: '8001011000002' }
  const claims = ['insured', 'contractor', 'beneficiary'].map(role => ({ fieldType: 'signature', fieldKey: `signature_${role}` }))
  const consent = [{ fieldType: 'signature', fieldKey: 'signature' }]
  for (const [contractorMode, beneficiaryMode, expected] of [
    ['same', 'insured', ['insured']],
    ['same', 'contractor', ['insured']],
    ['same', 'custom', ['insured', 'beneficiary']],
    ['different', 'insured', ['insured', 'contractor']],
    ['different', 'contractor', ['insured', 'contractor']],
    ['different', 'custom', ['insured', 'contractor', 'beneficiary']],
  ]) {
    const common = { insured, contractor, beneficiary, contractorMode, beneficiaryMode }
    const effective = resolveEffectiveRequestData(common)
    assert.deepEqual(requiredSignersForRequest(common, {}, effective, claims, consent).map(item => item.role), expected)
  }
})
