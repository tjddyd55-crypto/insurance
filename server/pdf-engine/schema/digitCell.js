/**
 * digits 칸 SSOT (#362·#363)
 *
 * - placement.x, placement.y = **칸 가로 중심** · **글자 baseline** (pt, PDF 좌하단 원점).
 * - placement.width / height = 칸 박스 크기; 편집기(PdfOverlayCanvas)는 동일 치수의 center 앵커 박스를 그린다.
 * - align: center, positionAnchor: center 가 기본(신규 digits·주민 칸).
 * - 레거시(앵커 없음): x,y = 글자 왼쪽 baseline — pdfTextLayout 주석 참고.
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