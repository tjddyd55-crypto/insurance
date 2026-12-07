export const VIEWER_MIN_ZOOM = 0.5
export const VIEWER_MAX_ZOOM = 4
export const VIEWER_MAX_CANVAS_SIDE = 4096

export function clampViewerZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1
  return Math.min(VIEWER_MAX_ZOOM, Math.max(VIEWER_MIN_ZOOM, scale))
}

export function pointerDistance(px: number, py: number, qx: number, qy: number): number {
  const dx = px - qx
  const dy = py - qy
  return Math.hypot(dx, dy)
}

/** 두 손가락 거리 비율로 새 줌 (기준 줌 × 비율, clamp 적용) */
export function pinchScaleFromDistances(initialDist: number, nextDist: number, baseZoom: number): number {
  if (initialDist <= 0 || nextDist <= 0) return clampViewerZoom(baseZoom)
  const ratio = nextDist / initialDist
  return clampViewerZoom(baseZoom * ratio)
}

/** 스테이지 너비에 맞춘 줌 (padding 제외) */
export function computeFitScale(
  pageWidth: number,
  hostWidth: number,
  paddingPx = 24,
): number {
  if (pageWidth <= 0 || hostWidth <= paddingPx) return 1
  return clampViewerZoom((hostWidth - paddingPx) / pageWidth)
}

export function capCanvasDimension(cssSize: number, dpr: number): { cssSize: number; dpr: number } {
  const raw = cssSize * dpr
  if (raw <= VIEWER_MAX_CANVAS_SIDE) {
    return { cssSize, dpr }
  }
  const nextDpr = VIEWER_MAX_CANVAS_SIDE / cssSize
  return { cssSize, dpr: Math.max(1, nextDpr) }
}