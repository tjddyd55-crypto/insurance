import { describe, expect, it } from 'vitest'
import { hitTestOverlayMarkAtCanvasPoint } from './overlayMarkLabel'
import type { OverlayMark } from '../components/PdfOverlayCanvas'

describe('hitTestOverlayMarkAtCanvasPoint', () => {
  const pageSize = { widthPt: 595, heightPt: 842 }
  const canvasWidth = 595
  const canvasHeight = 842

  it('박스 마크 영역 안이면 id 를 반환한다', () => {
    const marks: OverlayMark[] = [
      {
        id: 'box-1',
        pageIndex: 0,
        x: 100,
        y: 200,
        width: 50,
        height: 30,
        label: '박스',
      },
    ]
    const cyBottom = ((pageSize.heightPt - 200) / pageSize.heightPt) * canvasHeight
    const heightPx = (30 / pageSize.heightPt) * canvasHeight
    const boxY = cyBottom - heightPx
    const yInside = boxY + heightPx / 2
    const id = hitTestOverlayMarkAtCanvasPoint(
      { marks, pageIndex: 0, pageSize, canvasWidth, canvasHeight },
      120,
      yInside,
    )
    expect(id).toBe('box-1')
  })

  it('center 앵커 박스는 중심 기준으로 hit 한다', () => {
    const marks: OverlayMark[] = [
      {
        id: 'center-box',
        pageIndex: 0,
        x: 200,
        y: 400,
        width: 40,
        height: 20,
        positionAnchor: 'center',
        label: '숫자칸',
      },
    ]
    const cx = (200 / pageSize.widthPt) * canvasWidth
    const cyBottom = ((pageSize.heightPt - 400) / pageSize.heightPt) * canvasHeight
    const id = hitTestOverlayMarkAtCanvasPoint(
      { marks, pageIndex: 0, pageSize, canvasWidth, canvasHeight },
      cx,
      cyBottom,
    )
    expect(id).toBe('center-box')
  })

  it('점 마크는 반경 안에서 hit 한다', () => {
    const marks: OverlayMark[] = [
      {
        id: 'point-1',
        pageIndex: 0,
        x: 50,
        y: 50,
        label: '점',
      },
    ]
    const cx = (50 / pageSize.widthPt) * canvasWidth
    const cyBottom = ((pageSize.heightPt - 50) / pageSize.heightPt) * canvasHeight
    const id = hitTestOverlayMarkAtCanvasPoint(
      { marks, pageIndex: 0, pageSize, canvasWidth, canvasHeight },
      cx + 5,
      cyBottom + 5,
    )
    expect(id).toBe('point-1')
  })
})