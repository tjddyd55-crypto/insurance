import type { OverlayMark } from '../components/PdfOverlayCanvas'

export interface OverlayMarkHitTestContext {
  marks: OverlayMark[]
  pageIndex: number
  pageSize: { widthPt: number; heightPt: number }
  canvasWidth: number
  canvasHeight: number
}

const MARK_POINT_HIT_RADIUS_PX = 12

/**
 * 캔버스 버퍼 좌표에서 맨 위(나중에 그려진) 마크 id 를 반환한다.
 * drawMarks 와 동일한 박스·점 geometry 를 쓴다.
 */
export function hitTestOverlayMarkAtCanvasPoint(
  ctx: OverlayMarkHitTestContext,
  x: number,
  y: number,
): string | null {
  const { marks, pageIndex, pageSize, canvasWidth, canvasHeight } = ctx
  const pageMarks = [...marks].filter((m) => m.pageIndex === pageIndex).reverse()
  for (const m of pageMarks) {
    const cx = (m.x / pageSize.widthPt) * canvasWidth
    const cyBottom = ((pageSize.heightPt - m.y) / pageSize.heightPt) * canvasHeight
    const hasBox =
      typeof m.width === 'number' &&
      typeof m.height === 'number' &&
      m.width > 0 &&
      m.height > 0
    if (hasBox) {
      const widthPx = ((m.width as number) / pageSize.widthPt) * canvasWidth
      const heightPx = ((m.height as number) / pageSize.heightPt) * canvasHeight
      const anchorCenter = m.positionAnchor === 'center'
      const boxX = anchorCenter ? cx - widthPx / 2 : cx
      const boxY = anchorCenter ? cyBottom - heightPx / 2 : cyBottom - heightPx
      if (x >= boxX && x <= boxX + widthPx && y >= boxY && y <= boxY + heightPx) {
        return m.id
      }
      continue
    }
    const dx = x - cx
    const dy = y - cyBottom
    if (dx * dx + dy * dy <= MARK_POINT_HIT_RADIUS_PX * MARK_POINT_HIT_RADIUS_PX) {
      return m.id
    }
  }
  return null
}