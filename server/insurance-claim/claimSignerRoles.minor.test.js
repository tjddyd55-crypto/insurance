import assert from 'node:assert/strict'
import test from 'node:test'
import {
  insuredSignatureProxyUsesGuardian,
  personRecordForSignerVerification,
  publicSignerRoleLabelForLink,
  requiredSignersForRequest,
  signatureRolesInForm,
} from './claimSignerRoles.js'
import { buildSignatureStatusForRequest } from './claimSignatureState.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'

test('미성년·법정대리인 서명란 없음 — 피보험자 서명은 법정대리인 대행', () => {
  const common = {
    insured: { name: '아이', ssn: '1501011', birthDate: '20150101' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
    guardian: { name: '어머니', ssn: '800101-1234567' },
    guardian2: null,
    claimant: null,
  }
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
  assert.equal(personRecordForSignerVerification(common, 'insured', rolesInForm)?.name, '어머니')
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