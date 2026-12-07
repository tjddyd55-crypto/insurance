import assert from 'node:assert/strict'
import test from 'node:test'
import { validateClaimCaseAttachmentBytes } from './claimCaseAttachmentValidation.js'

test('magic-byte validator accepts pdf jpg png webp', () => {
  assert.equal(validateClaimCaseAttachmentBytes(Buffer.from('%PDF-1.4')).ok, true)
  assert.equal(validateClaimCaseAttachmentBytes(Buffer.from([0xff, 0xd8, 0xff, 0x00])).ok, true)
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.equal(validateClaimCaseAttachmentBytes(png).ok, true)
  const webp = Buffer.alloc(12)
  webp.write('RIFF', 0)
  webp.write('WEBP', 8)
  assert.equal(validateClaimCaseAttachmentBytes(webp).ok, true)
})

test('magic-byte validator rejects heic exe empty', () => {
  assert.equal(validateClaimCaseAttachmentBytes(Buffer.alloc(0)).ok, false)
  const heic = Buffer.alloc(12)
  heic.write('ftyp', 4)
  heic.write('heic', 8)
  const r = validateClaimCaseAttachmentBytes(heic)
  assert.equal(r.ok, false)
  assert.match(r.message, /HEIC/)
  const exe = Buffer.from([0x4d, 0x5a, 0x00])
  assert.equal(validateClaimCaseAttachmentBytes(exe).ok, false)
})