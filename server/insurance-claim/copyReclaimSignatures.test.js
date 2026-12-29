import assert from 'node:assert/strict'
import test from 'node:test'
import { reclaimSignatureRoles } from './copyReclaimSignatures.js'

test('reclaimSignatureRoles keeps signer when document revision differs', () => {
  const signer = { role: 'insured', state: 'signed', personName: '합성 테스트 고객', signedBy: 'insured' }
  const source = { documentsReady: true, documentRevision: 'reviewed-a', requiredSigners: [signer] }
  const target = {
    documentsReady: true,
    documentRevision: 'reviewed-b',
    requiredSigners: [{ ...signer, state: 'missing' }],
  }
  assert.deepEqual(reclaimSignatureRoles(source, target), ['insured'])
})

test('reclaimSignatureRoles rejects different person name', () => {
  const signer = { role: 'insured', state: 'signed', personName: '합성 테스트 고객', signedBy: 'insured' }
  const source = { documentsReady: true, documentRevision: 'reviewed', requiredSigners: [signer] }
  const target = {
    documentsReady: true,
    documentRevision: 'reviewed',
    requiredSigners: [{ ...signer, personName: '다른 고객', state: 'missing' }],
  }
  assert.deepEqual(reclaimSignatureRoles(source, target), [])
})

test('reclaimSignatureRoles requires target documents ready', () => {
  const signer = { role: 'insured', state: 'signed', personName: '합성 테스트 고객', signedBy: 'insured' }
  const source = { documentsReady: true, documentRevision: 'reviewed', requiredSigners: [signer] }
  const target = { ...source, documentsReady: false, requiredSigners: [{ ...signer, state: 'missing' }] }
  assert.deepEqual(reclaimSignatureRoles(source, target), [])
})