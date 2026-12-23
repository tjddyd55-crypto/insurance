import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeMultipartClaimAttachmentName } from './claimAttachmentFilename.js'
import { normalizeUploadedFileName } from '../../shared/ai-assistant/customer-import/filenameEncoding.js'

test('normalizeUploadedFileName decodes latin1 mojibake for Korean receipt filename', () => {
  const utf8 = '영수증.jpg'
  const broken = Buffer.from(utf8, 'utf8').toString('latin1')
  assert.equal(normalizeUploadedFileName(broken), utf8)
})

test('native multipart filename decoding preserves web names and invalid escapes', () => {
  const name = '진단서.pdf'
  const encoded = encodeURIComponent(name)
  assert.equal(normalizeMultipartClaimAttachmentName(encoded, 'uri-component'), name)
  assert.equal(normalizeMultipartClaimAttachmentName(name), name)
  assert.equal(normalizeMultipartClaimAttachmentName('a%ZZ.pdf', 'uri-component'), 'a%ZZ.pdf')
})

test('uri-component header still applies latin1 repair after decode', () => {
  const utf8 = '영수증.jpg'
  const broken = Buffer.from(utf8, 'utf8').toString('latin1')
  assert.equal(normalizeMultipartClaimAttachmentName(broken), utf8)
})