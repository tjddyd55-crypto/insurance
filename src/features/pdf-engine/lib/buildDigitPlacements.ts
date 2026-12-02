import type { PdfPlacement, PdfTextOutputConfig } from '../types'

export const DIGIT_CELL_WIDTH_PT = 14
export const DIGIT_CELL_HEIGHT_PT = 16

export type DigitPlacementDraft = {
  page: number
  firstX: number
  firstY: number
  lastX: number
  lastY: number
  fontSize: number | null
  digitCount: number
  gapAfterIndex?: number | null
  extraGapPt?: number | null
}

/**
 * 첫·마지막 칸 좌표와 칸 수로 digits placement 배열을 생성한다.
 * gapAfterIndex(0-based) 뒤에 extraGapPt 만큼 x 간격을 추가한다.
 */
export function buildDigitPlacementsFromAnchors(draft: DigitPlacementDraft): PdfPlacement[] {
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

  const placements: PdfPlacement[] = []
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

/** 숫자 칸을 전체 이동(Δx, Δy). */
export function translatePlacements(
  placements: PdfPlacement[],
  deltaX: number,
  deltaY: number,
): PdfPlacement[] {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || (deltaX === 0 && deltaY === 0)) {
    return placements
  }
  return placements.map((p) => ({
    ...p,
    x: Math.round((p.x + deltaX) * 100) / 100,
    y: Math.round((p.y + deltaY) * 100) / 100,
  }))
}

export function defaultTextOutputForMode(mode: PdfTextOutputConfig['mode']): PdfTextOutputConfig {
  if (mode === 'digits') {
    return { mode: 'digits', digitCount: 13, digitAlign: 'left', valueKind: 'digits_only' }
  }
  if (mode === 'segments') {
    return { mode: 'segments', valueKind: 'digits_only', segmentPreset: 'custom' }
  }
  return { mode: 'text' }
}

/** segments 프리셋 → placement 메타 (좌표는 기존 유지·개수만 맞출 때). */
export function segmentMetaPresets(preset: string): Array<
  Pick<PdfPlacement, 'sliceStart' | 'sliceEnd' | 'datePart' | 'charIndex'>
> {
  switch (preset) {
    case 'ssn':
      return [
        { sliceStart: 0, sliceEnd: 6 },
        { sliceStart: 6, sliceEnd: 13 },
      ]
    case 'phone':
      return [
        { sliceStart: 0, sliceEnd: 3 },
        { sliceStart: 3, sliceEnd: 7 },
        { sliceStart: 7, sliceEnd: 11 },
      ]
    case 'date_ymd':
      return [{ datePart: 'year' }, { datePart: 'month' }, { datePart: 'day' }]
    case 'time_hm':
      return [{ datePart: 'hour' }, { datePart: 'minute' }]
    default:
      return []
  }
}