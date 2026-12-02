import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import {
  computeStampSingleLineX,
  isStampedTextHorizontallyInsideCenteredCell,
} from './pdfTextLayout.js'
import { DIGIT_CELL_WIDTH_PT } from '../schema/digitCell.js'
import { embedKoreanFont } from './fontProvider.js'
import { stampPdf } from './stampPdf.js'
import { normalizeFieldSpecList } from '../schema/fieldSpec.js'

/** 이전 stampSingleLine 가로 x (회귀 비교용) */
function legacyStampSingleLineX(placement, textWidthPt) {
  let x = placement.x
  if (placement.width != null && placement.width > 0) {
    const remain = placement.width - textWidthPt
    if (remain <= 0) {
      x = placement.x
    } else {
      x = placement.x + remain / 2
    }
  }
  return x
}

const TEXT_W = 24

test('레거시: width 없음 · align center/right/left → 모두 x 그대로', () => {
  for (const align of ['center', 'right', 'left']) {
    const placement = { x: 88, y: 100, align, width: null }
    assert.equal(
      computeStampSingleLineX(placement, TEXT_W),
      legacyStampSingleLineX(placement, TEXT_W),
      `align=${align}`,
    )
    assert.equal(computeStampSingleLineX(placement, TEXT_W), 88)
  }
})

test('레거시: width 100 · align center → 박스 내 중앙(align 필드 무시)', () => {
  const placement = { x: 50, y: 100, width: 100, align: 'center' }
  assert.equal(computeStampSingleLineX(placement, TEXT_W), legacyStampSingleLineX(placement, TEXT_W))
  assert.equal(computeStampSingleLineX(placement, TEXT_W), 88)
})

test('computeStampSingleLineX: 레거시 width 박스는 기존처럼 박스 내 중앙', () => {
  const placement = { x: 100, y: 200, width: 80, height: 12, align: 'left' }
  assert.equal(computeStampSingleLineX(placement, 40), legacyStampSingleLineX(placement, 40))
  assert.equal(computeStampSingleLineX(placement, 40), 120)
})

test('computeStampSingleLineX: positionAnchor center · width 칸', () => {
  const placement = {
    x: 50,
    y: 100,
    width: DIGIT_CELL_WIDTH_PT,
    height: 16,
    align: 'center',
    positionAnchor: 'center',
  }
  const tw = 6
  const drawX = computeStampSingleLineX(placement, tw)
  assert.equal(drawX, 50 - tw / 2)
  assert.notEqual(drawX, legacyStampSingleLineX(placement, tw))
  assert.equal(isStampedTextHorizontallyInsideCenteredCell(placement, tw), true)
})

test('positionAnchor center · width 없음 → align center 적용', () => {
  const placement = { x: 50, y: 100, align: 'center', positionAnchor: 'center' }
  assert.equal(computeStampSingleLineX(placement, 10), 45)
})

test('stampPdf: digits 한 글자가 center 앵커 칸 안에 그려진다', async (t) => {
  const fontPaths = [
    path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.otf'),
    path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.ttf'),
  ]
  let hasFont = false
  for (const p of fontPaths) {
    try {
      await access(p)
      hasFont = true
      break
    } catch {
      /* continue */
    }
  }
  if (!hasFont) {
    t.skip('font missing')
    return
  }

  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const font = await embedKoreanFont(doc)
  const fontSize = 11
  const glyph = '8'
  const textWidth = font.widthOfTextAtSize(glyph, fontSize)
  const centerX = 100

  const placement = {
    page: 0,
    x: centerX,
    y: 100,
    width: DIGIT_CELL_WIDTH_PT,
    height: 16,
    fontSize,
    align: 'center',
    positionAnchor: 'center',
  }

  const drawX = computeStampSingleLineX(placement, textWidth)
  assert.equal(isStampedTextHorizontallyInsideCenteredCell(placement, textWidth), true)

  const template = Buffer.from(await doc.save())
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'd',
      label: 'd',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      textOutput: { mode: 'digits', digitCount: 1, digitAlign: 'left' },
      placements: [{ ...placement, charIndex: 0 }],
    },
  ])
  const out = await stampPdf(template, fields, { d: glyph })
  assert.ok(out.byteLength > template.byteLength)
  assert.ok(Math.abs(drawX - (centerX - textWidth / 2)) < 0.01)
})