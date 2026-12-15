import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { embedKoreanFont } from './fontProvider.js'
import {
  assertAllTextLayouts,
  assertAllTextLayoutsDetailed,
  computeMaxFittingPrefixLength,
} from './pdfTextLayout.js'

async function loadFont(t) {
  try {
    await access(path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.otf'))
  } catch {
    t.skip('font missing')
    return null
  }
  const doc = await PDFDocument.create()
  return embedKoreanFont(doc)
}

test('assertAllTextLayoutsDetailed: 복수 필드 문제 수집', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const box = { page: 0, x: 10, y: 10, width: 30, height: 10 }
  const fields = [
    { fieldKey: 'claim_accident_place', fieldType: 'text', label: 'claim_accident_place', placements: [box] },
    { fieldKey: 'claim_description', fieldType: 'text', label: 'claim_description', placements: [box] },
  ]
  const values = {
    claim_accident_place: '가'.repeat(40),
    claim_description: '나'.repeat(50),
  }
  const detailed = assertAllTextLayoutsDetailed(fields, font, values, {}, {
    companyName: '테스트손해',
    documentKind: 'claim',
  })
  assert.equal(detailed.ok, false)
  assert.equal(detailed.problems.length, 2)
  assert.match(detailed.problems[0].message, /테스트손해 청구서/)
  assert.match(detailed.problems[0].message, /약 \d+자/)
  const legacy = assertAllTextLayouts(fields, font, values)
  assert.equal(legacy.ok, false)
  assert.ok(legacy.fieldLabel)
  assert.notEqual(legacy.fieldLabel, 'claim_accident_place')
})

test('computeMaxFittingPrefixLength: 맞는 접두 길이', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const field = {
    fieldKey: 'insured_address',
    fieldType: 'text',
    label: 'insured_address',
    textOutput: { mode: 'text' },
    placements: [{ page: 0, x: 10, y: 10, width: 35, height: 12 }],
  }
  const value = '가'.repeat(60)
  const max = computeMaxFittingPrefixLength(field, font, 9, value)
  assert.ok(max > 0)
  assert.ok(max < value.length)
})