import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDigitPlacementsFromAnchors,
  translatePlacements,
} from './digitPlacementLayout.js'
import { DIGIT_CELL_HEIGHT_PT, DIGIT_CELL_WIDTH_PT } from '../schema/digitCell.js'

test('digits 칸 — center 앵커·편집기 오버레이 박스와 동일 치수', () => {
  const placements = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 72,
    firstY: 700,
    lastX: 86,
    lastY: 700,
    fontSize: 11,
    digitCount: 1,
  })
  assert.equal(placements[0].positionAnchor, 'center')
  assert.equal(placements[0].width, DIGIT_CELL_WIDTH_PT)
  assert.equal(placements[0].height, DIGIT_CELL_HEIGHT_PT)
  assert.equal(placements[0].align, 'center')
})

test('13칸 gapAfterIndex=5 간격', () => {
  const placements = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 72,
    firstY: 700,
    lastX: 72 + 12 * 14,
    lastY: 700,
    fontSize: 11,
    digitCount: 13,
    gapAfterIndex: 5,
    extraGapPt: 8,
  })
  assert.equal(placements.length, 13)
  assert.equal(placements[5].x, 72 + 5 * 14)
  assert.equal(placements[6].x, 72 + 6 * 14 + 8)
  assert.equal(placements[12].charIndex, 12)
})

test('전체 이동 후 좌표 보존', () => {
  const base = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 10,
    firstY: 20,
    lastX: 30,
    lastY: 20,
    fontSize: null,
    digitCount: 3,
  })
  const moved = translatePlacements(base, 5, -2)
  assert.equal(moved[0].x, 15)
  assert.equal(moved[0].y, 18)
})

test('개별 칸 수정 — charIndex 유지', () => {
  const base = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 100,
    firstY: 500,
    lastX: 200,
    lastY: 500,
    fontSize: 11,
    digitCount: 4,
  })
  const edited = base.map((p, i) => (i === 2 ? { ...p, x: p.x + 3, y: p.y + 1 } : p))
  assert.equal(edited[2].charIndex, 2)
  assert.equal(edited[2].x, base[2].x + 3)
})