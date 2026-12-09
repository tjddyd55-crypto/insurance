import assert from 'node:assert/strict'
import test from 'node:test'
import {
  requiredSignersForRequest,
  signatureRoleFromField,
  signatureRoleFromFieldSpec,
  isInsuredMinorAtKstToday,
} from './claimSignerRoles.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'

test('signatureRoleFromField maps preset keys', () => {
  assert.equal(signatureRoleFromField('signature_insured', ''), 'insured')
  assert.equal(signatureRoleFromField('consent_p3_signature_guardian_2', ''), 'guardian2')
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

test('isInsuredMinorAtKstToday uses KST age boundary', () => {
  const now = new Date('2026-12-08T00:00:00+09:00')
  assert.equal(isInsuredMinorAtKstToday('', '20000101', now), false)
  assert.equal(isInsuredMinorAtKstToday('', '20150101', now), true)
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
