import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertPngSignatureBytes,
  assertSignatureStorageKeyForRequest,
  maskKoreanPersonName,
  normalizeClaimFaxNumberInput,
} from './claimSignatureUtils.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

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