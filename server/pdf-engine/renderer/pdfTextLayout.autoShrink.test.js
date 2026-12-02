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

test('computeMultilineStampPlan: autoShrink 없으면 develop 과 동일(고정 fontSize·줄 수 상한)', () => {
  const placement = {
    width: 120,
    height: 28,
    fontSize: 11,
    maxLines: 2,
    minFontSize: 6.5,
  }
  const without = computeMultilineStampPlan({
    font: mockFont,
    value: LONG_TEXT,
    placement,
    fontSizePt: 11,
  })
  assert.equal(without.fontSize, 11)
  assert.ok(without.drawLines.length <= 2)

  const withShrink = computeMultilineStampPlan({
    font: mockFont,
    value: LONG_TEXT,
    placement: { ...placement, autoShrink: true },
    fontSizePt: 11,
  })
  assert.ok(withShrink.fontSize <= without.fontSize)
  assert.ok(withShrink.drawLines.length <= 2)
  assert.ok(withShrink.fontSize < without.fontSize || withShrink.drawLines.length < without.drawLines.length)
})