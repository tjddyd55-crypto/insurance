import { resolvePlacementBox } from './pdfTextLayout.js'

const SIGNATURE_BOX_SCALE = 0.35
/** 박스 대비 서명 이미지가 들어가는 안쪽 영역 비율(가로·세로 각 동일). */
export const SIGNATURE_INNER_BOX_RATIO = 0.92

/**
 * 서명 이미지가 그려질 사각형(박스 + 종횡비 유지 스케일)을 계산한다.
 *
 * 박스 좌표는 `resolvePlacementBox`와 동일(관리자 오버레이·텍스트 스탬프와 일치).
 * width/height 가 없으면 이미지 크기×{@link SIGNATURE_BOX_SCALE} 을 박스로 쓰며,
 * `positionAnchor === 'center'` 이면 placement.x/y 는 그 박스의 중심이다.
 *
 * 박스 안 배치 규칙:
 * - 가로·세로 각 {@link SIGNATURE_INNER_BOX_RATIO}(기본 92%) 안쪽 영역에 맞추고, 배치는 전체 박스 기준 중앙(종횡비 유지).
 * - `placement.align` 은 무시한다. (서명 필드는 편집기 기본값 align='left' 가 저장되며,
 *   이를 적용하면 기존 서명 배치가 가로로 밀린다.)
 *
 * @param {import('../schema/fieldSpec.js').FieldSpec['placements'][number]} placement
 * @param {number} iw 이미지 너비(px)
 * @param {number} ih 이미지 높이(px)
 * @returns {{ x: number, y: number, width: number, height: number, boxLeft: number, boxBottom: number, boxWidth: number, boxHeight: number }}
 */
export function computeSignatureDrawRect(placement, iw, ih) {
  const boxWidth =
    placement.width != null && placement.width > 0 ? placement.width : iw * SIGNATURE_BOX_SCALE
  const boxHeight =
    placement.height != null && placement.height > 0 ? placement.height : ih * SIGNATURE_BOX_SCALE

  const box = resolvePlacementBox({
    ...placement,
    width: boxWidth,
    height: boxHeight,
  })

  const innerWidth = boxWidth * SIGNATURE_INNER_BOX_RATIO
  const innerHeight = boxHeight * SIGNATURE_INNER_BOX_RATIO
  const scale = Math.min(innerWidth / iw, innerHeight / ih)
  const width = iw * scale
  const height = ih * scale
  const x = box.left + (boxWidth - width) / 2
  const y = box.bottom + (boxHeight - height) / 2

  return {
    x,
    y,
    width,
    height,
    boxLeft: box.left,
    boxBottom: box.bottom,
    boxWidth,
    boxHeight,
  }
}