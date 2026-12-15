import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { embedKoreanFont } from './fontProvider.js'
import {
  computeSingleLineStampPlan,
  computeTextTypeStampPlan,
  DEFAULT_MIN_FONT_SIZE_PT,
  isPerCharacterTextPlacement,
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

const ONE_LINE_BOX = { page: 0, x: 107.91, y: 396.36, width: 270.52, height: 20.23, align: 'center' }
const TWO_LINE_BOX = { page: 0, x: 60, y: 300, width: 150, height: 34, align: 'left' }

test('한 줄 적합 시 computeSingleLineStampPlan 결과 불변 회귀', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const plan = computeSingleLineStampPlan({ font, value: '짧은 경위', placement: ONE_LINE_BOX, fontSizePt: 9 })
  assert.equal(plan.overflow, false)
  assert.equal(plan.fontSize, 9)
  assert.ok(plan.textWidth <= ONE_LINE_BOX.width + 0.01)
})

test('2줄 높이 칸: 긴 주소는 wrap fallback 으로 overflow 없음', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const field = { fieldKey: 'insured_address', fieldType: 'text', label: 'insured_address', textOutput: { mode: 'text' } }
  const value =
    '서울특별시 강남구 테헤란로 1234567 아주아주 긴 도로명 주소 상세동 호수까지 포함한 문자열'
  const wrapped = computeTextTypeStampPlan({
    font,
    value,
    placement: TWO_LINE_BOX,
    fontSizePt: 9,
    field,
  })
  assert.equal(wrapped.mode, 'multiline')
  assert.equal(wrapped.plan.overflow, false)
  assert.ok(wrapped.plan.fontSize >= DEFAULT_MIN_FONT_SIZE_PT - 0.01)
})

test('2줄로도 부족하면 overflow 와 maxChars 계산 가능', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const field = { fieldKey: 'claim_description', fieldType: 'text', label: 'x', textOutput: { mode: 'text' } }
  const tiny = { page: 0, x: 10, y: 10, width: 40, height: 14 }
  const value = '가'.repeat(80)
  const wrapped = computeTextTypeStampPlan({ font, value, placement: tiny, fontSizePt: 9, field })
  assert.equal(wrapped.plan.overflow, true)
})

test('charIndex placement 은 wrap fallback 미적용', async (t) => {
  const field = { fieldKey: 'insured_phone', fieldType: 'text', label: 'x', textOutput: { mode: 'digits' } }
  const p = { page: 0, x: 10, y: 10, width: 80, height: 34, charIndex: 0 }
  assert.equal(isPerCharacterTextPlacement(field, p), true)
})