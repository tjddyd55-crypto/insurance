import assert from 'node:assert/strict'
import test from 'node:test'
import { reclaimSignatureRoles } from './copyReclaimSignatures.js'

test('retains a completed signature only for the same reviewed PDF revision and signer', () => {
  const signer = { role: 'insured', state: 'signed', personName: '합성 테스트 고객' }
  const source = { documentsReady: true, documentRevision: 'reviewed', requiredSigners: [signer] }
  const target = { ...source, requiredSigners: [{ ...signer, state: 'missing' }] }
  assert.deepEqual(reclaimSignatureRoles(source, target), ['insured'])
  assert.deepEqual(reclaimSignatureRoles(source, { ...target, documentRevision: 'changed' }), [])
  assert.deepEqual(reclaimSignatureRoles(source, { ...target, documentsReady: false }), [])
  assert.deepEqual(reclaimSignatureRoles(source, { ...target, requiredSigners: [{ ...signer, personName: '다른 고객' }] }), [])
})
