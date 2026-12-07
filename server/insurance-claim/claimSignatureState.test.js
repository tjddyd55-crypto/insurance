import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSignaturesForGenerate } from './claimSignatureState.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'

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