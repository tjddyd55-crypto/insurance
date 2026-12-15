import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifyUploadFile,
  sniffJpeg,
  sniffPdf,
  sniffPng,
} from './materialShareFileValidation.js'

test('magic bytes reject spoofed extension', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const asJpg = classifyUploadFile('jpg', pngHeader)
  assert.ok('error' in asJpg)
})

test('jpeg png pdf accepted with matching ext', () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])
  assert.equal(classifyUploadFile('jpg', jpg).kind, 'image')
  assert.equal(sniffJpeg(jpg), true)
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(8)])
  assert.equal(sniffPng(png), true)
  assert.equal(classifyUploadFile('png', png).kind, 'image')
  const pdf = Buffer.from('%PDF-1.4\n%âãÏÓ\n')
  assert.equal(sniffPdf(pdf), true)
  assert.equal(classifyUploadFile('pdf', pdf).kind, 'pdf')
})

test('svg gif exe docm rejected', () => {
  assert.ok('error' in classifyUploadFile('svg', Buffer.from('<svg')))
  assert.ok('error' in classifyUploadFile('gif', Buffer.from('GIF89a')))
  assert.ok('error' in classifyUploadFile('exe', Buffer.alloc(4)))
  assert.ok('error' in classifyUploadFile('docm', Buffer.alloc(8)))
})

test('html rejects nul bytes', () => {
  const bad = Buffer.from('<html>\0</html>')
  assert.ok('error' in classifyUploadFile('html', bad))
  const ok = Buffer.from('<html><body>hi</body></html>', 'utf8')
  assert.equal(classifyUploadFile('html', ok).kind, 'html')
})