/**
 * 공통 텍스트 렌더링(한 줄·여러 줄) 배치 검증 — 관리자 사각형 ↔ PDF 출력 영역 일치.
 * 실제 Noto Sans KR 폰트로 계산한다(폰트 없으면 skip).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { embedKoreanFont } from './fontProvider.js'
import {
  assertTextFieldLayout,
  computeMultilineStampPlan,
  computeSingleLineStampPlan,
  getInkMetrics,
  resolvePlacementBox,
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

/** 글리프 잉크 상·하단(pt) */
function inkSpan(ink, baseline, fs) {
  return { top: baseline + ink.top * fs, bottom: baseline + ink.bottom * fs }
}

const BOX = { page: 0, x: 107.91, y: 396.36, width: 270.52, height: 20.23, align: 'center' } // 롯데 치료경위(사용자 보정 사각형)

test('resolvePlacementBox: corner/center 는 관리자 오버레이와 동일', () => {
  assert.deepEqual(resolvePlacementBox({ x: 10, y: 20, width: 30, height: 8 }), {
    left: 10, bottom: 20, width: 30, height: 8,
  })
  assert.deepEqual(resolvePlacementBox({ x: 10, y: 20, width: 30, height: 8, positionAnchor: 'center' }), {
    left: -5, bottom: 16, width: 30, height: 8,
  })
})

test('한 줄: 짧은 텍스트는 수직 중앙, 사각형 안', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const ink = getInkMetrics(font)
  const plan = computeSingleLineStampPlan({ font, value: '짧은 경위', placement: BOX, fontSizePt: 9 })
  const span = inkSpan(ink, plan.y, plan.fontSize)
  const mid = (span.top + span.bottom) / 2
  assert.ok(Math.abs(mid - (BOX.y + BOX.height / 2)) < 0.01)
  assert.ok(span.bottom >= BOX.y && span.top <= BOX.y + BOX.height)
  assert.equal(plan.overflow, false)
  assert.equal(plan.fontSize, 9)
})

test('한 줄: 긴 텍스트는 자동 축소되어 너비 안, 줄바꿈 없음(개행은 공백)', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const value = '2026-12-01 교통사고로 인한 우측 어깨 통증 및 요추 염좌로 정형외과 내원하여 치료\n물리치료 병행'
  const plan = computeSingleLineStampPlan({ font, value, placement: { ...BOX, minFontSize: 5 }, fontSizePt: 9 })
  assert.ok(plan.fontSize < 9)
  assert.ok(plan.textWidth <= BOX.width + 0.01)
  assert.ok(!plan.text.includes('\n'))
  assert.equal(plan.overflow, false)
})

test('한 줄: 최소 글자 크기에서도 넘치면 overflow + 수정 안내', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const value = '가'.repeat(200)
  const plan = computeSingleLineStampPlan({ font, value, placement: BOX, fontSizePt: 9 })
  assert.equal(plan.overflow, true)
  const r = assertTextFieldLayout({ label: '치료경위', fieldKey: 'k', fieldType: 'text', placements: [BOX] }, font, 9, value)
  assert.equal(r.ok, false)
  assert.match(r.message, /입력 내용을 줄여 주세요/)
})

test('한글·영문·숫자 혼합도 사각형 폭 안', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const plan = computeSingleLineStampPlan({
    font, value: 'MRI 촬영 후 L4-5 디스크 2026.12.01 / ABC123', placement: BOX, fontSizePt: 9,
  })
  assert.ok(plan.textWidth <= BOX.width + 0.01)
  assert.equal(plan.overflow, false)
})

test('한 줄: 칸 높이보다 큰 글자 크기는 칸 높이에 맞춰 축소', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const ink = getInkMetrics(font)
  const p = { page: 0, x: 50, y: 100, width: 200, height: 10 }
  const plan = computeSingleLineStampPlan({ font, value: '가나다', placement: p, fontSizePt: 14 })
  assert.ok(plan.fontSize * ink.height <= 10 + 0.01)
  const span = inkSpan(ink, plan.y, plan.fontSize)
  assert.ok(span.bottom >= 100 - 0.01 && span.top <= 110 + 0.01)
})

test('여러 줄: 2줄·3줄 블록이 사각형 수직 중앙, 영역 안, 첫째·둘째 줄 모두 출력', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const ink = getInkMetrics(font)
  const box = { page: 0, x: 60, y: 300, width: 150, height: 34 }
  for (const [value, expectLines] of [
    ['가나다라마바사 아자차카타파하 가나다라마바사 아자차카타파하', 2],
    ['가나다라마바사 아자차카타파하 가나다라마바사 아자차카타파하 가나다라마바사 아자차카타파하 1234567 abcdefg', 3],
  ]) {
    const plan = computeMultilineStampPlan({ font, value, placement: { ...box, minFontSize: 5 }, fontSizePt: 8 })
    assert.equal(plan.overflow, false)
    assert.ok(plan.drawLines.length >= 2)
    if (expectLines === 2) assert.equal(plan.drawLines.length, 2)
    const top = inkSpan(ink, plan.baselines[0], plan.fontSize).top
    const bottom = inkSpan(ink, plan.baselines[plan.baselines.length - 1], plan.fontSize).bottom
    assert.ok(top <= box.y + box.height + 0.01, `top ${top}`)
    assert.ok(bottom >= box.y - 0.01, `bottom ${bottom}`)
    assert.ok(Math.abs((top + bottom) / 2 - (box.y + box.height / 2)) < 0.01)
    for (const ln of plan.drawLines) assert.ok(font.widthOfTextAtSize(ln, plan.fontSize) <= box.width + 0.01)
    assert.equal(plan.drawLines.join('').replace(/\s/g, ''), value.replace(/\s/g, ''))
  }
})

test('여러 줄: 영역을 넘는 내용은 자르지 않고 overflow + 수정 안내', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const box = { page: 0, x: 60, y: 300, width: 60, height: 12 }
  const value = '가나다라마바사 아자차카타파하 가나다라마바사 아자차카타파하 가나다라마바사 아자차카타파하'
  const plan = computeMultilineStampPlan({ font, value, placement: box, fontSizePt: 8 })
  assert.equal(plan.overflow, true)
  assert.equal(plan.drawLines.join('').replace(/\s/g, ''), value.replace(/\s/g, ''))
  const r = assertTextFieldLayout({ label: '사고경위', fieldKey: 'k', fieldType: 'textarea', placements: [box] }, font, 8, value)
  assert.equal(r.ok, false)
  assert.match(r.message, /줄여 주세요/)
})

test('positionAnchor=center 사각형도 같은 규칙', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const ink = getInkMetrics(font)
  const p = { page: 0, x: 200, y: 500, width: 100, height: 14, positionAnchor: 'center' }
  const plan = computeSingleLineStampPlan({ font, value: '센터', placement: p, fontSizePt: 9 })
  const span = inkSpan(ink, plan.y, plan.fontSize)
  assert.ok(Math.abs((span.top + span.bottom) / 2 - 500) < 0.01)
})

test('폰트: 문맥 대체 글리프 없음 — 레이아웃 글리프가 cmap 글리프와 동일(폭 계산 == 출력 폭)', async (t) => {
  const font = await loadFont(t)
  if (!font) return
  const fk = font.embedder.font
  const v = 'MRI 촬영 후 L4-5 disc 2026.12.01 / ABC123 통원'
  const glyphs = fk.layout(v, font.embedder.fontFeatures).glyphs
  const cmapIds = [...v].map((c) => fk.glyphForCodePoint(c.codePointAt(0)).id)
  assert.deepEqual(glyphs.map((g) => g.id), cmapIds)
})
