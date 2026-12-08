import test from 'node:test'
import assert from 'node:assert/strict'
import { computeMultilineStampPlan } from './pdfTextLayout.js'

const LONG_TEXT =
  '가상 치료경위: QA 검증용 여러 줄\n2025-12-02 내원 후 통원 치료. 추가로 한 줄 더 넣어 세로 공간을 압박합니다.'

/** 폰트 파일 없이 줄바꿈·축소 로직만 검증 */
const mockFont = {
  widthOfTextAtSize(text, size) {
    return String(text).length * size * 0.45
  },
}

test('computeMultilineStampPlan: 공통 엔진 — 항상 minFont 까지 축소, 내용은 자르지 않고 overflow 로 알림', () => {
  const placement = { width: 120, height: 28, fontSize: 11, maxLines: 2, minFontSize: 6.5 }
  const plan = computeMultilineStampPlan({ font: mockFont, value: LONG_TEXT, placement, fontSizePt: 11 })
  assert.ok(plan.fontSize <= 11 && plan.fontSize >= 6.5)
  if (!plan.overflow) assert.ok(plan.drawLines.length <= 2)

  /* 어떤 크기로도 못 담는 경우: 줄을 자르지 않고 overflow=true */
  const tiny = computeMultilineStampPlan({
    font: mockFont,
    value: LONG_TEXT,
    placement: { width: 40, height: 10, fontSize: 11, minFontSize: 6.5 },
    fontSizePt: 11,
  })
  assert.equal(tiny.overflow, true)
  assert.equal(tiny.fontSize, 6.5)
  assert.ok(tiny.drawLines.join('').replace(/\s/g, '').length >= LONG_TEXT.replace(/\s/g, '').length)
})
