/**
 * 원본 PDF 바이트 + 필드 정의 + 입력값 → 스탬핑된 PDF 바이트.
 */

import { PDFDocument, rgb } from 'pdf-lib'
import { embedKoreanFont } from './fontProvider.js'
import {
  DEFAULT_FONT_SIZE_PT,
  computeMultilineStampPlan,
  computeStampSingleLineX,
  effectiveFontSizePt,
} from './pdfTextLayout.js'
import {
  CHECKBOX_MARK_GLYPH,
  checkboxMarkFontSizePt,
  isCheckboxPlacementChecked,
} from './checkboxStampLogic.js'
import { resolvePlacementStampText } from './resolvePlacementStampText.js'

/** @typedef {import('../schema/fieldSpec.js').FieldSpec} FieldSpec */
/** @typedef {FieldSpec['placements'][number]} Placement */

/** 사용자 입력 텍스트/마크는 항상 검정으로 고정한다. */
const STAMP_COLOR_BLACK = rgb(0, 0, 0)
const STAMP_MASK_WHITE = rgb(1, 1, 1)
const CELL_PAD_FOR_MASK = 2

function drawPlacementBackgroundMask(page, placement, options = {}) {
  if (placement.maskBackground !== true) return
  const w = placement.width && placement.width > 0 ? placement.width : null
  const h = placement.height && placement.height > 0 ? placement.height : null
  if (w == null || h == null) return
  let left
  let bottom
  if (options.textareaBaseline === true) {
    const fontSize =
      placement.fontSize && placement.fontSize > 0 ? placement.fontSize : DEFAULT_FONT_SIZE_PT
    const padTop = fontSize * 0.85 + CELL_PAD_FOR_MASK
    const topPad = fontSize * 0.35
    left = placement.x
    bottom = placement.y - h + padTop
    const maskH = h + topPad
    page.drawRectangle({
      x: left,
      y: bottom,
      width: w,
      height: maskH,
      color: STAMP_MASK_WHITE,
      borderWidth: 0,
    })
    return
  } else if (placement.positionAnchor === 'center') {
    left = placement.x - w / 2
    bottom = placement.y - h / 2
  } else {
    left = placement.x
    bottom = placement.y
  }
  page.drawRectangle({
    x: left,
    y: bottom,
    width: w,
    height: h,
    color: STAMP_MASK_WHITE,
    borderWidth: 0,
  })
}

function fontSizeForField(fieldKey, placement, overridesByFieldKey) {
  return effectiveFontSizePt(placement?.fontSize ?? null, overridesByFieldKey ?? {}, fieldKey)
}

function stampSingleLine({ page, font, placement, value, overridesByFieldKey, fieldKey }) {
  if (!value) return
  drawPlacementBackgroundMask(page, placement)
  const fontSize = fontSizeForField(fieldKey, placement, overridesByFieldKey)
  const textWidth = font.widthOfTextAtSize(value, fontSize)
  let x = computeStampSingleLineX(placement, textWidth)
  let y = placement.y
  if (placement.height && placement.height > 0) {
    if (placement.positionAnchor === 'center') {
      const cellBottom = placement.y - placement.height / 2
      y = cellBottom + (placement.height - fontSize) / 2 + fontSize * 0.15
    } else {
      y = placement.y + (placement.height - fontSize) / 2 + fontSize * 0.15
    }
  }
  page.drawText(value, {
    x,
    y,
    size: fontSize,
    font,
    color: STAMP_COLOR_BLACK,
  })
}

function stampMultiLine({ page, font, placement, value, overridesByFieldKey, fieldKey }) {
  if (!value) return
  const fontSizePt = fontSizeForField(fieldKey, placement, overridesByFieldKey)
  const textareaMask =
    placement.maskBackground === true &&
    placement.positionAnchor !== 'center'
  drawPlacementBackgroundMask(page, { ...placement, fontSize: fontSizePt }, { textareaBaseline: textareaMask })
  const { fontSize, drawLines, lineHeight } = computeMultilineStampPlan({
    font,
    value,
    placement,
    fontSizePt,
  })

  drawLines.forEach((line, idx) => {
    page.drawText(line, {
      x: placement.x,
      y: placement.y - idx * lineHeight,
      size: fontSize,
      font,
      color: STAMP_COLOR_BLACK,
    })
  })
}

/** checkbox: 박스 중앙에 ✓ 문자 (네모는 원본 PDF 에 있다고 가정). */
function stampCheckMarkGlyph({ page, font, placement }) {
  const boxW = placement.width && placement.width > 0 ? placement.width : DEFAULT_FONT_SIZE_PT
  const boxH = placement.height && placement.height > 0 ? placement.height : DEFAULT_FONT_SIZE_PT
  const fontSize = checkboxMarkFontSizePt(placement)
  const textWidth = font.widthOfTextAtSize(CHECKBOX_MARK_GLYPH, fontSize)
  const x = placement.x + (boxW - textWidth) / 2
  const y = placement.y + (boxH - fontSize) / 2 + fontSize * 0.15
  page.drawText(CHECKBOX_MARK_GLYPH, {
    x,
    y,
    size: fontSize,
    font,
    color: STAMP_COLOR_BLACK,
  })
}

/** @deprecated 레거시 라인 체크 — checkboxStyle 이 check 가 아닐 때만 사용. */
function stampCheckMarkLines({ page, placement }) {
  const size =
    placement.fontSize && placement.fontSize > 0 ? placement.fontSize : DEFAULT_FONT_SIZE_PT
  const boxW = placement.width && placement.width > 0 ? placement.width : size
  const boxH = placement.height && placement.height > 0 ? placement.height : size
  const markSize = Math.min(boxW, boxH) * 0.85
  const left = placement.x + (boxW - markSize) / 2
  const bottom = placement.y + (boxH - markSize) / 2

  const p1 = { x: left + markSize * 0.1, y: bottom + markSize * 0.5 }
  const p2 = { x: left + markSize * 0.4, y: bottom + markSize * 0.15 }
  const p3 = { x: left + markSize * 0.9, y: bottom + markSize * 0.85 }
  const thickness = Math.max(1, markSize * 0.12)
  const color = STAMP_COLOR_BLACK
  page.drawLine({ start: p1, end: p2, thickness, color })
  page.drawLine({ start: p2, end: p3, thickness, color })
}

/** radio 선택: 빨간색 테두리 원만(내부 비채움). pdf-lib 는 color·borderColor 를 동시에 넣으면 채워진 원처럼 보일 수 있어 테두리만 지정한다. */
const STAMP_RADIO_OUTLINE = rgb(0.937, 0.267, 0.267)

/**
 * radio: 선택 영역 안에 빨간 테두리 원(지름=min(w,h)×0.8).
 * drawCircle 의 size 파라미터는 반경(semi-axis 류).
 */
function stampRadioCircleOutline({ page, placement }) {
  const boxW = placement.width && placement.width > 0 ? placement.width : DEFAULT_FONT_SIZE_PT
  const boxH = placement.height && placement.height > 0 ? placement.height : DEFAULT_FONT_SIZE_PT
  const diameter = Math.min(boxW, boxH) * 0.8
  const r = diameter / 2
  const cx = placement.x + boxW / 2
  const cy = placement.y + boxH / 2
  page.drawCircle({
    x: cx,
    y: cy,
    size: r,
    borderColor: STAMP_RADIO_OUTLINE,
    borderWidth: Math.max(1, r * 0.12),
  })
}

function stampCheckbox({ page, font, placement, value }) {
  if (!isCheckboxPlacementChecked(value, placement)) return
  const style = placement.checkboxStyle === 'lines' ? 'lines' : 'check'
  if (style === 'check') {
    if (!font) return
    stampCheckMarkGlyph({ page, font, placement })
    return
  }
  stampCheckMarkLines({ page, placement })
}

function stampRadio({ page, placement, value }) {
  if (!value) return
  if (placement.optionValue !== value) return
  stampRadioCircleOutline({ page, placement })
}

function dispatchStamp(fieldType) {
  switch (fieldType) {
    case 'textarea':
      return stampMultiLine
    case 'text':
      return stampSingleLine
    case 'checkbox':
      return stampCheckbox
    case 'radio':
      return stampRadio
    case 'signature':
      return () => {}
    default: {
      throw new Error(`지원하지 않는 필드 타입: ${fieldType}`)
    }
  }
}

function shouldSkipEmpty(fieldType, value) {
  if (fieldType === 'checkbox') return false
  return !value
}

function needsFont(fieldType) {
  return fieldType === 'text' || fieldType === 'textarea' || fieldType === 'checkbox'
}

function fieldNeedsEmbeddedFont(field, values) {
  if (field.fieldType === 'checkbox') {
    const value = values[field.fieldKey] ?? ''
    return field.placements.some((p) => isCheckboxPlacementChecked(value, p))
  }
  if (!needsFont(field.fieldType)) return false
  const value = values[field.fieldKey] ?? ''
  return !shouldSkipEmpty(field.fieldType, value)
}

async function stampSignatureField(pdfDoc, pages, field, pngBytes) {
  let image
  try {
    image = await pdfDoc.embedPng(pngBytes)
  } catch {
    return
  }
  const iw = image.width
  const ih = image.height
  for (const placement of field.placements) {
    const page = pages[placement.page]
    if (!page) {
      continue
    }
    const boxW = placement.width && placement.width > 0 ? placement.width : iw * 0.35
    const boxH = placement.height && placement.height > 0 ? placement.height : ih * 0.35
    const scale = Math.min(boxW / iw, boxH / ih)
    const w = iw * scale
    const h = ih * scale
    const left = placement.x + (boxW - w) / 2
    const bottom = placement.y + (boxH - h) / 2
    page.drawImage(image, { x: left, y: bottom, width: w, height: h })
  }
}

/**
 * @param {Buffer | Uint8Array} templatePdfBytes
 * @param {FieldSpec[]} fields
 * @param {Record<string, string>} values
 * @param {Record<string, Buffer | Uint8Array>} [signaturePngByFieldKey]
 * @param {Record<string, number>} [fontSizeOverridesByFieldKey] 필드별 런타임 글자 크기(pt)
 * @returns {Promise<Buffer>}
 */
export async function stampPdf(
  templatePdfBytes,
  fields,
  values,
  signaturePngByFieldKey = {},
  fontSizeOverridesByFieldKey = {},
) {
  const pdfDoc = await PDFDocument.load(templatePdfBytes)
  const pages = pdfDoc.getPages()
  if (pages.length === 0) {
    throw new Error('템플릿 PDF 에 페이지가 없습니다.')
  }

  const hasTextStamp = fields.some((f) => fieldNeedsEmbeddedFont(f, values))
  const font = hasTextStamp ? await embedKoreanFont(pdfDoc) : null

  const overrides =
    typeof fontSizeOverridesByFieldKey === 'object' && fontSizeOverridesByFieldKey != null
      ? fontSizeOverridesByFieldKey
      : {}

  for (const field of fields) {
    if (field.fieldType === 'signature') {
      const png = signaturePngByFieldKey[field.fieldKey]
      if (!png || png.length === 0) {
        continue
      }
      await stampSignatureField(pdfDoc, pages, field, png)
      continue
    }
    const value = values[field.fieldKey] ?? ''
    if (shouldSkipEmpty(field.fieldType, value)) {
      continue
    }
    const stamp = dispatchStamp(field.fieldType)
    for (const placement of field.placements) {
      const page = pages[placement.page]
      if (!page) {
        continue
      }
      const placementValue = resolvePlacementStampText(value, field, placement)
      if (shouldSkipEmpty(field.fieldType, placementValue)) {
        continue
      }
      stamp({
        page,
        font,
        placement,
        value: placementValue,
        overridesByFieldKey: overrides,
        fieldKey: field.fieldKey,
      })
    }
  }

  const out = await pdfDoc.save()
  return Buffer.from(out)
}
