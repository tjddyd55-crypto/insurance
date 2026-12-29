import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertPngSignatureBytes,
  assertSignatureStorageKeyForRequest,
  loadSignaturePngForRequest,
  maskKoreanPersonName,
  normalizeClaimFaxNumberInput,
  signatureStorageUserCandidates,
} from './claimSignatureUtils.js'
import { buildClaimRequestSignatureStorageKey } from './storage/claimRequestAttachmentStorage.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const tinyPng = Buffer.concat([PNG_MAGIC, Buffer.alloc(8)])

test('assertPngSignatureBytes validates magic', () => {
  assert.equal(assertPngSignatureBytes(Buffer.concat([PNG_MAGIC, Buffer.alloc(8)])).ok, true)
  assert.equal(assertPngSignatureBytes(Buffer.from('notpng')).ok, false)
})

test('assertSignatureStorageKeyForRequest enforces request prefix', () => {
  const key = 'insurance/claim-requests/u1/9/signatures/insured-x.png'
  const bad = assertSignatureStorageKeyForRequest(key, 'u1', 8)
  assert.equal(bad.ok, false)
  const ok = assertSignatureStorageKeyForRequest(key, 'u1', 9)
  assert.equal(ok.ok, true)
})

test('maskKoreanPersonName masks middle', () => {
  assert.equal(maskKoreanPersonName('홍길동'), '홍*동')
})

test('normalizeClaimFaxNumberInput digit length', () => {
  assert.equal(normalizeClaimFaxNumberInput('02-1234-5678').ok, true)
  assert.equal(normalizeClaimFaxNumberInput('12').ok, false)
})

test('signatureStorageUserCandidates includes createdBy and extra ids', () => {
  const list = signatureStorageUserCandidates(
    { id: 9, createdBy: 'owner-a' },
    { signedBy: 'remote-user' },
    ['viewer'],
  )
  assert.deepEqual(new Set(list), new Set(['owner-a', 'remote-user', 'viewer']))
})

test('loadSignaturePngForRequest resolves storage via request.createdBy prefix', async () => {
  const owner = 'owner-a'
  const key = buildClaimRequestSignatureStorageKey(owner, 9, 'insured', 'signature.png')
  let calls = []
  const png = await loadSignaturePngForRequest({
    original: { storageKey: key },
    request: { id: 9, createdBy: owner },
    getObject: async (path) => {
      calls.push(path)
      if (path === key) return tinyPng
      throw new Error('unexpected')
    },
  })
  assert.ok(png?.length)
  assert.deepEqual(calls, [key])
})

test('loadSignaturePngForRequest reads inline base64 without storage', async () => {
  const png = await loadSignaturePngForRequest({
    original: { inlinePngBase64: tinyPng.toString('base64') },
    request: { id: 1, createdBy: 'u' },
    getObject: async () => {
      throw new Error('should not fetch')
    },
  })
  assert.ok(png?.length)
})