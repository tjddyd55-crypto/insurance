import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeUploadedFileName } from '../../shared/ai-assistant/customer-import/filenameEncoding.js'

test('normalizeUploadedFileName decodes latin1 mojibake for Korean receipt filename', () => {
  const utf8 = '영수증.jpg'
  const broken = Buffer.from(utf8, 'utf8').toString('latin1')
  assert.equal(normalizeUploadedFileName(broken), utf8)
})