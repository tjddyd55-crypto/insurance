import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMaterialShareContentDisposition,
  isLatin1MojibakeUtf8String,
  normalizeMaterialShareOriginalName,
  repairLatin1MojibakeFilename,
  truncateByCodePoints,
} from './materialShareFilename.js'

test('mojibake detector accepts latin1-misdecoded utf8 only', () => {
  const kor = '보험 안내.pdf'
  assert.equal(isLatin1MojibakeUtf8String(kor), false)

  const mojibake = Buffer.from(kor, 'utf8').toString('latin1')
  assert.equal(isLatin1MojibakeUtf8String(mojibake), true)
  assert.equal(repairLatin1MojibakeFilename(mojibake), kor)
})

test('mojibake detector rejects pure ascii and invalid round-trip', () => {
  assert.equal(isLatin1MojibakeUtf8String('report.pdf'), false)
  const broken = '\xc0\xc0'
  assert.equal(isLatin1MojibakeUtf8String(broken), false)
})

test('normalize preserves Korean punctuation and NFC', () => {
  const name = normalizeMaterialShareOriginalName('  보험/안내  (최종).html  ')
  assert.equal(name, '보험_안내  (최종).html')
})

test('truncate by code points for long names', () => {
  const long = '가'.repeat(300)
  assert.equal([...truncateByCodePoints(long, 255)].length, 255)
})

test('Content-Disposition handles Korean quotes semicolon emoji', () => {
  const name = '보험 안내(최종) v2 & 표.pdf'
  const header = buildMaterialShareContentDisposition('attachment', name)
  assert.match(header, /^attachment;/)
  const star = header.match(/filename\*=UTF-8''(.+)$/)?.[1]
  assert.equal(decodeURIComponent(star), name)

  const semi = 'a;b"c.pdf'
  const h2 = buildMaterialShareContentDisposition('inline', semi)
  assert.match(h2, /filename="a_b_c\.pdf"/)
  assert.equal(decodeURIComponent(h2.match(/filename\*=UTF-8''(.+)$/)?.[1]), semi)

  const emoji = '문서📄.pdf'
  const h3 = buildMaterialShareContentDisposition('inline', emoji)
  assert.equal(decodeURIComponent(h3.match(/filename\*=UTF-8''(.+)$/)?.[1]), emoji)
})