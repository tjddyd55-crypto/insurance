/**
 * digits 칸 SSOT — placement (x,y) = 칸 중심 x · 글자 baseline y, align center, positionAnchor center.
 */

export const DIGIT_CELL_WIDTH_PT = 14
export const DIGIT_CELL_HEIGHT_PT = 16

export const PLACEMENT_ANCHORS = Object.freeze(['corner', 'center'])

/**
 * @param {unknown} raw
 * @returns {'corner' | 'center' | null}
 */
export function normalizePlacementPositionAnchor(raw) {
  const str = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (str === 'center') return 'center'
  return null
}