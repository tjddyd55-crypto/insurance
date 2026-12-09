import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSignatureStatusForRequest, validateSignaturesForGenerate } from './claimSignatureState.js'
import { computeSignedContentHash, resolveEffectiveRequestData } from './claimCaseService.js'

test('validateSignaturesForGenerate returns SIGNATURE_REQUIRED when missing', () => {
  const common = {
    insured: { name: 'A', ssn: '', birthDate: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured', label: '', required: true }]
  const result = validateSignaturesForGenerate(common, {}, effective, fields, [], {}, 1, [10, 11])
  assert.equal(result.ok, false)
  assert.equal(result.code, 'SIGNATURE_REQUIRED')
})

test('validateSignaturesForGenerate returns SIGNATURE_STALE on hash mismatch', () => {
  const common = {
    insured: { name: 'A', ssn: '', birthDate: '' },
    contractorMode: 'same',
    contractor: {},
    beneficiaryMode: 'insured',
    beneficiary: {},
  }
  const effective = resolveEffectiveRequestData(common, {})
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured', label: '' }]
  const result = validateSignaturesForGenerate(
    common,
    {},
    effective,
    fields,
    [],
    { insuredSignature: { storageKey: 'k', contentHash: 'deadbeef' } },
    1,
    [10, 11],
  )
  assert.equal(result.ok, false)
  assert.equal(result.code, 'SIGNATURE_STALE')
})
test('changing a PDF template revision invalidates only signatures bound to the changed documents', () => {
  const common = { insured: { name: 'QA', ssn: '8001011000000' }, contractorMode: 'same' }
  const effective = resolveEffectiveRequestData(common)
  const fields = [{ fieldType: 'signature', fieldKey: 'signature_insured' }]
  const hash = computeSignedContentHash(effective, 7, [21, 22])
  const signature = { insuredSignature: { storageKey: 'synthetic', method: 'in_person', contentHash: hash, documentRevision: 'reviewed' } }
  assert.equal(buildSignatureStatusForRequest(common, {}, effective, fields, [], signature, hash, 'reviewed')[0].state, 'signed')
  assert.equal(buildSignatureStatusForRequest(common, {}, effective, fields, [], signature, hash, 'updated')[0].state, 'stale')
})
