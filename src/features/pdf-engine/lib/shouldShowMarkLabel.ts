/** PdfOverlayCanvas 이름표 표시 여부 — 선택·호버 마크만 라벨을 그린다. */
export type MarkLabelVisibilityInput = {
  id: string
  selected?: boolean
}

export function shouldShowMarkLabel(
  mark: MarkLabelVisibilityInput,
  hoveredMarkId: string | null,
): boolean {
  if (mark.selected) return true
  if (hoveredMarkId != null && mark.id === hoveredMarkId) return true
  return false
}