/**
 * PDF 텍스트 줄바꿈·영역 초과 검사 — stampPdf 와 레이아웃 사전 검증에서 공통 사용.
 */

import { DIGIT_CELL_WIDTH_PT } from '../schema/digitCell.js'

export const DEFAULT_FONT_SIZE_PT = 11
/** stampPdf 의 stampMultiLine 과 동일 */
export const MULTI_LINE_FACTOR = 1.35

/**
 * @typedef {import('pdf-lib').PDFFont} PDFFont
 */

/**
 * 서버 렌더·클라이언트 캔버스 측정이 동일한 규칙을 쓰도록 wrap 텍스트.
 */
export function wrapText(value, font, fontSize, maxWidthPt) {
  const result = []
  const paragraphs = String(value ?? '').split(/\r?\n/)
  for (const para of paragraphs) {
    if (maxWidthPt == null) {
      result.push(para)
      continue
    }
    if (para === '') {
      result.push('')
      continue
    }
    const words = para.split(/(\s+)/).filter((w) => w.length > 0)
    let line = ''
    for (const word of words) {
      const next = line + word
      if (font.widthOfTextAtSize(next, fontSize) <= maxWidthPt || line === '') {
        line = next
      } else {
        result.push(line.trimEnd())
        line = word.trimStart()
      }
    }
    if (line) {
      result.push(line.trimEnd())
    }
  }
  return result
}

/**
 * @typedef {{ ok: boolean, message?: string, fieldLabel?: string, fieldKey?: string }} PdfLayoutAssertResult
 */

/**
 * 단일 줄 drawText 의 x (좌측 시작). y 는 placement.y = baseline.
 *
 * 규칙:
 * - width 있고 positionAnchor≠center: placement.x = 박스 좌하단 x (레거시). 박스 안 가로 중앙.
 * - width 있고 positionAnchor=center (#362/#363 SSOT): placement.x = 칸 가로 중심, placement.y = baseline y
 *   (PdfOverlayCanvas center 박스와 동일 — digitCell.js 주석 참고).
 * - width 없음 + positionAnchor≠center: align 무시, x = 글자 왼쪽 (레거시).
 * - width 없음 + positionAnchor=center: align 로 x 조정 (digits).
 *
 * @param {{ x: number, y?: number, width?: number | null, height?: number | null, align?: string, positionAnchor?: string | null }} placement
 * @param {number} textWidthPt
 */
export function computeStampSingleLineX(placement, textWidthPt) {
  const align = typeof placement.align === 'string' ? placement.align : 'left'
  const w = placement.width
  const anchor = placement.positionAnchor === 'center' ? 'center' : 'corner'

  if (w != null && w > 0 && anchor !== 'center') {
    const remain = w - textWidthPt
    if (remain <= 0) return placement.x
    return placement.x + remain / 2
  }

  if (w != null && w > 0 && anchor === 'center') {
    const left = placement.x - w / 2
    const remain = w - textWidthPt
    if (remain <= 0) return left
    if (align === 'right') return left + remain
    if (align === 'center') return left + remain / 2
    return left
  }

  if (anchor === 'center') {
    if (align === 'center') return placement.x - textWidthPt / 2
    if (align === 'right') return placement.x - textWidthPt
    return placement.x
  }
  return placement.x
}

/**
 * @param {{ x: number, width?: number | null, positionAnchor?: string | null }} placement
 * @param {number} textWidthPt
 * @returns {boolean}
 */
export function isStampedTextHorizontallyInsideCenteredCell(placement, textWidthPt) {
  const w = placement.width != null && placement.width > 0 ? placement.width : DIGIT_CELL_WIDTH_PT
  if (placement.positionAnchor !== 'center') {
    return true
  }
  const cellLeft = placement.positionAnchor === 'center' ? placement.x - w / 2 : placement.x
  const cellRight = placement.positionAnchor === 'center' ? placement.x + w / 2 : placement.x + w
  const drawX = computeStampSingleLineX(placement, textWidthPt)
  return drawX >= cellLeft - 0.01 && drawX + textWidthPt <= cellRight + 0.01
}

export function effectiveFontSizePt(baseFromPlacement, overridesByFieldKey, fieldKey) {
  const o = overridesByFieldKey?.[fieldKey]
  if (typeof o === 'number' && Number.isFinite(o) && o > 0) {
    return Math.round(o * 10) / 10
  }
  if (baseFromPlacement != null && Number.isFinite(baseFromPlacement) && baseFromPlacement > 0) {
    return Math.round(Number(baseFromPlacement) * 10) / 10
  }
  return DEFAULT_FONT_SIZE_PT
}

const DEFAULT_MIN_FONT_SIZE_PT = 6.5

/**
 * textarea 멀티라인 스탬프 — autoShrink 는 명시 opt-in.
 *
 * @param {object} args
 * @param {PDFFont} args.font
 * @param {string} args.value
 * @param {import('../schema/fieldSpec.js').FieldSpec['placements'][number]} args.placement
 * @param {number} args.fontSizePt
 * @returns {{ fontSize: number, drawLines: string[], lineHeight: number }}
 */
export function computeMultilineStampPlan({ font, value, placement, fontSizePt }) {
  const maxWidth = placement.width && placement.width > 0 ? placement.width : null
  const minFont =
    placement.minFontSize && placement.minFontSize > 0 ? placement.minFontSize : DEFAULT_MIN_FONT_SIZE_PT
  const placementMaxLines =
    placement.maxLines && placement.maxLines > 0
      ? placement.maxLines
      : placement.height && placement.height > 0
        ? null
        : null

  if (placement.autoShrink !== true) {
    const fontSize = fontSizePt
    const lineHeight = fontSize * MULTI_LINE_FACTOR
    const maxLines =
      placementMaxLines ??
      (placement.height && placement.height > 0 ? Math.max(1, Math.floor(placement.height / lineHeight)) : null)
    const lines = wrapText(value, font, fontSize, maxWidth)
    const drawLines = maxLines != null ? lines.slice(0, maxLines) : lines
    return { fontSize, drawLines, lineHeight }
  }

  let fontSize = fontSizePt
  let drawLines = []
  while (fontSize >= minFont) {
    const lineHeight = fontSize * MULTI_LINE_FACTOR
    const maxLines =
      placementMaxLines ??
      (placement.height && placement.height > 0 ? Math.max(1, Math.floor(placement.height / lineHeight)) : null)
    const lines = wrapText(value, font, fontSize, maxWidth)
    if (maxLines == null || lines.length <= maxLines) {
      drawLines = maxLines != null ? lines.slice(0, maxLines) : lines
      break
    }
    const nextSize = Math.max(minFont, fontSize - 0.5)
    if (nextSize >= fontSize) {
      break
    }
    fontSize = nextSize
  }
  if (drawLines.length === 0) {
    const lineHeight = fontSize * MULTI_LINE_FACTOR
    const maxLines =
      placementMaxLines ??
      (placement.height && placement.height > 0 ? Math.max(1, Math.floor(placement.height / lineHeight)) : 1)
    const lines = wrapText(value, font, minFont, maxWidth)
    drawLines = lines.slice(0, maxLines ?? lines.length)
    fontSize = minFont
  }
  const lineHeight = fontSize * MULTI_LINE_FACTOR
  return { fontSize, drawLines, lineHeight }
}

/**
 * @param {{ width: number | null | undefined }} placement
 */
function exceedsSingleLineHorizontal(font, text, fontSizePt, placement) {
  const w = placement.width
  const maxW = w != null && w > 0 ? w : null
  if (!text || maxW == null) return false
  return font.widthOfTextAtSize(text, fontSizePt) > maxW
}

function fail(fieldLabel, msg, fieldKey) {
  return {
    ok: false,
    message: `"${fieldLabel}" ${msg}`,
    fieldKey,
    fieldLabel,
  }
}

/**
 * text: 한 줄 규격 — 개행 시 공백으로 합친 뒤 가로 초과 검사.
 * 높이가 있으면 1줄 높이 박스에 맞는지(줄 수) 간접 검사.
 *
 * textarea: wrap 적용 후 세로 줄 수 제한 및 각 줄 가로 제한(double-check).
 *
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {PDFFont} font
 * @param {number} fontSizePt
 * @param {string} value
 * @returns {PdfLayoutAssertResult}
 */
export function assertTextFieldLayout(field, font, fontSizePt, value) {
  if (!value) return { ok: true }
  const lbl = field.label
  const lineHeight = fontSizePt * MULTI_LINE_FACTOR

  if (field.fieldType === 'text') {
    const flat = String(value).replace(/\r?\n/g, ' ').trimEnd()
    /* 오른쪽 과다 공백도 너비에 포함 — trimStart만 */
    const t = flat.trimStart()

    for (const p of field.placements) {
      const mw = p.width != null && p.width > 0 ? p.width : null
      if (mw != null && font.widthOfTextAtSize(t, fontSizePt) > mw) {
        return fail(lbl, `값이 입력 영역(가로)을 초과했습니다.`, field.fieldKey)
      }

      const mh = p.height != null && p.height > 0 ? p.height : null
      if (mh != null) {
        const maxLines = Math.max(1, Math.floor(mh / lineHeight))
        /*
         * 폭 없으면 wrap 이 한 줄 — 있으면 wrap 로 실제 줄 수 산출.
         * text 타입 폼은 한 줄 목적이라 maxLines 초과만 막음.
         */
        const wrapped = wrapText(t, font, fontSizePt, mw)
        if (wrapped.length > maxLines) {
          return fail(lbl, `값이 입력 영역(세로)을 초과했습니다.`, field.fieldKey)
        }
      }
    }
    return { ok: true }
  }

  if (field.fieldType === 'textarea') {
    const txt = String(value)
    for (const p of field.placements) {
      const mw = p.width != null && p.width > 0 ? p.width : null
      const mh = p.height != null && p.height > 0 ? p.height : null
      const lines = wrapText(txt, font, fontSizePt, mw)
      /* 개행 포함 단문단이 폭 무제한 일 때 줄이 너무 길면 */
      if (mw != null) {
        for (const line of lines) {
          if (font.widthOfTextAtSize(line, fontSizePt) > mw + 1e-6) {
            return fail(lbl, `값이 입력 영역(가로)을 초과했습니다.`, field.fieldKey)
          }
        }
      }
      if (mh != null) {
        const maxLines = Math.max(1, Math.floor(mh / lineHeight))
        if (lines.length > maxLines) {
          return fail(lbl, `값이 입력 영역(세로)을 초과했습니다.`, field.fieldKey)
        }
      }
    }
    return { ok: true }
  }

  return { ok: true }
}

/**
 * 모든 텍스트형 필드를 검사한다.
 *
 * @param {import('../schema/fieldSpec.js').FieldSpec[]} fields
 * @param {PDFFont} font
 * @param {Record<string, string>} normalizedValues
 * @param {Record<string, number>} fontSizeOverrides
 * @returns {PdfLayoutAssertResult}
 */
export function assertAllTextLayouts(fields, font, normalizedValues, fontSizeOverrides = {}) {
  for (const f of fields) {
    if (f.fieldType !== 'text' && f.fieldType !== 'textarea') continue
    const raw = normalizedValues[f.fieldKey] ?? ''
    const placement0 = f.placements[0]
    const baseFs = placement0?.fontSize ?? null
    const fsPt = effectiveFontSizePt(baseFs, fontSizeOverrides, f.fieldKey)
    const r = assertTextFieldLayout(f, font, fsPt, raw)
    if (!r.ok) return r
  }
  return { ok: true }
}

/**
 * 빈 문서에 한글 폰트만 임베드 후 텍스트 영역 초과 검사.
 *
 * @param {import('../schema/fieldSpec.js').FieldSpec[]} fields
 * @param {Record<string, string>} normalizedValues
 * @param {Record<string, number>} fontSizeOverrides
 */
export async function assertAllTextLayoutsWithEmbeddedFont(
  fields,
  normalizedValues,
  fontSizeOverrides = {},
) {
  const overrides = typeof fontSizeOverrides === 'object' && fontSizeOverrides != null ? fontSizeOverrides : {}
  const texts = fields.some(
    (f) =>
      (f.fieldType === 'text' || f.fieldType === 'textarea') &&
      String(normalizedValues[f.fieldKey] ?? '').length > 0,
  )
  if (!texts && Object.keys(overrides).length === 0) {
    return { ok: true }
  }

  const { PDFDocument } = await import('pdf-lib')
  const { embedKoreanFont } = await import('./fontProvider.js')
  const doc = await PDFDocument.create()
  const font = await embedKoreanFont(doc)
  return assertAllTextLayouts(fields, font, normalizedValues, overrides)
}
