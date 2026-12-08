import { describe, expect, it } from 'vitest'
import { buildDigitPlacementsFromAnchors, translatePlacements } from './buildDigitPlacements'

describe('buildDigitPlacementsFromAnchors', () => {
  it('computes equal spacing and gap after index', () => {
    const placements = buildDigitPlacementsFromAnchors({
      page: 0,
      firstX: 100,
      firstY: 700,
      lastX: 160,
      lastY: 700,
      fontSize: 11,
      digitCount: 4,
      gapAfterIndex: 1,
      extraGapPt: 10,
    })
    expect(placements).toHaveLength(4)
    expect(placements[0].x).toBe(100)
    expect(placements[1].x).toBe(120)
    expect(placements[2].x).toBe(150)
    expect(placements[3].x).toBe(170)
    expect(placements.map((p) => p.charIndex)).toEqual([0, 1, 2, 3])
  })
})

describe('13-digit SSN grid with gap after index 5', () => {
  it('matches server qa digitPlacementLayout contract', () => {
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
    expect(placements).toHaveLength(13)
    expect(placements[6].x).toBe(72 + 6 * 14 + 8)
  })
})

describe('translatePlacements', () => {
  it('shifts all coordinates', () => {
    const src = buildDigitPlacementsFromAnchors({
      page: 0,
      firstX: 0,
      firstY: 0,
      lastX: 20,
      lastY: 0,
      fontSize: null,
      digitCount: 2,
    })
    const moved = translatePlacements(src, 5, -3)
    expect(moved[0].x).toBe(5)
    expect(moved[0].y).toBe(-3)
  })
})