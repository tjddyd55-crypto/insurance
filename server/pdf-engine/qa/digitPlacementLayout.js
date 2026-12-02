/**
 * digits 칸 좌표 자동 계산 (QA·node:test용 — 프론트 buildDigitPlacements 와 동일 규칙).
 */
import {
  DIGIT_CELL_HEIGHT_PT,
  DIGIT_CELL_WIDTH_PT,
} from '../schema/digitCell.js'

/**
 * @param {{
 *   page: number,
 *   firstX: number,
 *   firstY: number,
 *   lastX: number,
 *   lastY: number,
 *   fontSize: number | null,
 *   digitCount: number,
 *   gapAfterIndex?: number | null,
 *   extraGapPt?: number | null,
 * }} draft
 */
export function buildDigitPlacementsFromAnchors(draft) {
  const count = Math.max(1, Math.floor(draft.digitCount))
  if (count === 1) {
      return [
      {
        page: draft.page,
        x: draft.firstX,
        y: draft.firstY,
        width: DIGIT_CELL_WIDTH_PT,
        height: DIGIT_CELL_HEIGHT_PT,
        fontSize: draft.fontSize,
        align: 'center',
        positionAnchor: 'center',
        optionValue: null,
        charIndex: 0,
      },
    ]
  }

  const spanX = draft.lastX - draft.firstX
  const spanY = draft.lastY - draft.firstY
  const baseStepX = spanX / (count - 1)
  const baseStepY = spanY / (count - 1)
  const gapIdx =
    draft.gapAfterIndex != null && draft.gapAfterIndex >= 0 ? Math.floor(draft.gapAfterIndex) : null
  const extra = draft.extraGapPt != null && draft.extraGapPt > 0 ? draft.extraGapPt : 0

  const placements = []
  for (let i = 0; i < count; i += 1) {
    const xOffset = gapIdx != null && i > gapIdx ? extra : 0
    placements.push({
      page: draft.page,
      x: Math.round((draft.firstX + baseStepX * i + xOffset) * 100) / 100,
      y: Math.round((draft.firstY + baseStepY * i) * 100) / 100,
      width: DIGIT_CELL_WIDTH_PT,
      height: DIGIT_CELL_HEIGHT_PT,
      fontSize: draft.fontSize,
      align: 'center',
      positionAnchor: 'center',
      optionValue: null,
      charIndex: i,
    })
  }
  return placements
}

export function translatePlacements(placements, deltaX, deltaY) {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || (deltaX === 0 && deltaY === 0)) {
    return placements
  }
  return placements.map((p) => ({
    ...p,
    x: Math.round((p.x + deltaX) * 100) / 100,
    y: Math.round((p.y + deltaY) * 100) / 100,
  }))
}