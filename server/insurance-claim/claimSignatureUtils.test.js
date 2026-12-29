import assert from 'node:assert/strict'
import test from 'node:test'
import {
  loadSignaturePngForRequest,
  signatureStorageUserCandidates,
} from './claimSignatureUtils.js'
import { buildClaimRequestSignatureStorageKey } from './storage/claimRequestAttachmentStorage.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const tinyPng = Buffer.concat([PNG_MAGIC, Buffer.from('rest')])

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