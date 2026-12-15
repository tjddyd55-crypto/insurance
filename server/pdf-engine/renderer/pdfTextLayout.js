/**
 * PDF 텍스트 줄바꿈·영역 초과 검사 — stampPdf 와 레이아웃 사전 검증에서 공통 사용.
 */

import { DIGIT_CELL_WIDTH_PT } from '../schema/digitCell.js'
import { resolvePlacementStampText } from './resolvePlacementStampText.js'
import { resolveClaimFieldUserLabel } from '../../insurance-claim/claimFieldUserLabel.js'
import { buildPdfOverflowUserMessage } from '../../insurance-claim/claimPdfOverflowMessages.js'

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

export const DEFAULT_MIN_FONT_SIZE_PT = 6.5
const FIT_EPS = 0.01

/**
 * 폰트 글리프 실제 잉크 범위(em 비율) — 수직 중앙 정렬 기준.
 * 한글 "가" 글리프 bbox(Noto Sans KR: -0.077 ~ 0.827em)를 폰트에서 직접 읽는다.
 * 읽을 수 없으면 Noto Sans KR 실측 상수를 쓴다. 보험사별 보정값은 쓰지 않는다.
 *
 * @param {PDFFont} font
 * @returns {{ top: number, bottom: number, center: number, height: number }}
 */
export function getInkMetrics(font) {
  let top = 0.827
  let bottom = -0.077
  try {
    const fk = font?.embedder?.font
    if (fk && typeof fk.layout === 'function') {
      const upm = fk.unitsPerEm || 1000
      const bb = fk.layout('가').bbox
      if (bb && Number.isFinite(bb.maxY) && Number.isFinite(bb.minY) && bb.maxY > bb.minY) {
        top = bb.maxY / upm
        bottom = bb.minY / upm
      }
    }
  } catch {
    /* fallback constants */
  }
  return { top, bottom, center: (top + bottom) / 2, height: top - bottom }
}

/**
 * 관리자 사각형(PDF user space, 원점 좌하단) — 관리자 PdfOverlayCanvas 의 drawMarks 와 동일 규칙.
 *   corner: x,y = 좌하단, 위로 height
 *   center: x,y = 박스 중심
 *
 * @returns {{ left: number, bottom: number, width: number | null, height: number | null }}
 */
export function resolvePlacementBox(placement) {
  const w = placement.width != null && placement.width > 0 ? placement.width : null
  const h = placement.height != null && placement.height > 0 ? placement.height : null
  const center = placement.positionAnchor === 'center'
  return {
    left: center && w != null ? placement.x - w / 2 : placement.x,
    bottom: center && h != null ? placement.y - h / 2 : placement.y,
    width: w,
    height: h,
  }
}

function minFontFor(placement, fontSizePt) {
  const m =
    placement.minFontSize && placement.minFontSize > 0 ? placement.minFontSize : DEFAULT_MIN_FONT_SIZE_PT
  return Math.min(m, fontSizePt)
}

/**
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {import('../schema/fieldSpec.js').FieldSpec['placements'][number]} placement
 */
export function isPerCharacterTextPlacement(field, placement) {
  if (placement.charIndex != null) return true
  if (placement.sliceStart != null || placement.sliceEnd != null || placement.datePart != null) {
    return true
  }
  const mode = field.textOutput?.mode ?? 'text'
  return mode === 'digits'
}

/**
 * @param {{ height: number | null }} box
 * @param {import('../schema/fieldSpec.js').FieldSpec['placements'][number]} placement
 * @param {number} fs
 * @param {{ height: number }} ink
 */
export function maxLinesForBoxAtFont(box, placement, fs, ink) {
  const capLines = placement.maxLines && placement.maxLines > 0 ? placement.maxLines : null
  let n = null
  if (box.height != null) {
    const lh = fs * MULTI_LINE_FACTOR
    n = Math.max(0, Math.floor((box.height - ink.height * fs) / lh + FIT_EPS) + 1)
  }
  if (capLines != null) n = n == null ? capLines : Math.min(n, capLines)
  return n
}

/** 한 줄 텍스트: 개행은 공백으로 합친다(줄바꿈 금지). */
export function flattenSingleLine(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .trimEnd()
}

/**
 * text 타입(한 줄) 배치 계획.
 *  - 줄바꿈 없음, 사각형 너비 안에서 출력, 넘치면 minFont 까지 자동 축소
 *  - 사각형 높이가 있으면 수직 중앙(글리프 잉크 중심 = 사각형 중심), 글자 높이가 칸보다 크면 축소
 *  - minFont 에서도 너비 초과 시 overflow=true (호출측이 수정 안내)
 *
 * @returns {{ text: string, fontSize: number, x: number, y: number, textWidth: number, overflow: boolean }}
 */
export function computeSingleLineStampPlan({ font, value, placement, fontSizePt }) {
  const text = flattenSingleLine(value)
  const box = resolvePlacementBox(placement)
  const ink = getInkMetrics(font)
  const minFont = minFontFor(placement, fontSizePt)
  let fontSize = fontSizePt
  if (box.height != null) {
    const byHeight = Math.floor((box.height / ink.height) * 10) / 10
    fontSize = Math.min(fontSize, Math.max(byHeight, minFont))
  }
  let textWidth = font.widthOfTextAtSize(text, fontSize)
  if (box.width != null && textWidth > box.width + FIT_EPS) {
    const scaled = Math.floor(((fontSize * box.width) / textWidth) * 10) / 10
    fontSize = Math.max(minFont, Math.min(fontSize, scaled))
    textWidth = font.widthOfTextAtSize(text, fontSize)
  }
  const overflow = box.width != null && textWidth > box.width + FIT_EPS
  const y = box.height != null ? box.bottom + box.height / 2 - ink.center * fontSize : placement.y
  const x = computeStampSingleLineX(placement, textWidth)
  return { text, fontSize, x, y, textWidth, overflow }
}

/**
 * text 타입 한 줄 배치 — 넘치면(높이 2줄 이상) 여러 줄 fallback. assert·stampPdf 공통.
 *
 * @param {import('../schema/fieldSpec.js').FieldSpec} [field]
 * @returns {{ mode: 'single', plan: ReturnType<typeof computeSingleLineStampPlan> } | { mode: 'multiline', plan: ReturnType<typeof computeMultilineStampPlan> }}
 */
export function computeTextTypeStampPlan({ font, value, placement, fontSizePt, field }) {
  const box = resolvePlacementBox(placement)
  const perChar = field && isPerCharacterTextPlacement(field, placement)
  if (perChar || box.height == null) {
    return { mode: 'single', plan: computeSingleLineStampPlan({ font, value, placement, fontSizePt }) }
  }

  const single = computeSingleLineStampPlan({ font, value, placement, fontSizePt })
  if (!single.overflow) {
    return { mode: 'single', plan: single }
  }

  const ink = getInkMetrics(font)
  const minFont = minFontFor(placement, fontSizePt)
  const maxLines = maxLinesForBoxAtFont(box, placement, minFont, ink)
  if (maxLines == null || maxLines < 2) {
    return { mode: 'single', plan: single }
  }

  const multi = computeMultilineStampPlan({
    font,
    value: flattenSingleLine(value),
    placement,
    fontSizePt,
  })
  return { mode: 'multiline', plan: multi }
}

/**
 * textarea(여러 줄) 배치 계획 — 사각형 너비·높이 모두 적용, 실제 글꼴 폭으로 줄바꿈.
 * 최대 줄 수 = 사각형 높이로 계산(placement.maxLines 가 있으면 추가 상한).
 * 필요하면 minFont 까지 축소하고, 그래도 안 들어가면 overflow=true(내용은 자르지 않음).
 * 텍스트 블록 전체를 사각형 수직 중앙에 둔다(줄 중심 간격 = lineHeight).
 *
 * @returns {{ fontSize: number, drawLines: string[], lineHeight: number, baselines: number[], xs: number[], overflow: boolean, maxLines: number | null }}
 */
export function computeMultilineStampPlan({ font, value, placement, fontSizePt }) {
  const box = resolvePlacementBox(placement)
  const ink = getInkMetrics(font)
  const minFont = minFontFor(placement, fontSizePt)
  const capLines = placement.maxLines && placement.maxLines > 0 ? placement.maxLines : null

  const maxLinesAt = (fs) => {
    let n = null
    if (box.height != null) {
      const lh = fs * MULTI_LINE_FACTOR
      n = Math.max(0, Math.floor((box.height - ink.height * fs) / lh + FIT_EPS) + 1)
    }
    if (capLines != null) n = n == null ? capLines : Math.min(n, capLines)
    return n
  }

  let fontSize = fontSizePt
  let lines = wrapText(value, font, fontSize, box.width)
  let fits = false
  for (let fs = fontSizePt; fs >= minFont - 1e-9; fs = Math.round((fs - 0.25) * 100) / 100) {
    const l = wrapText(value, font, fs, box.width)
    const max = maxLinesAt(fs)
    fontSize = fs
    lines = l
    if (max == null || l.length <= max) {
      fits = true
      break
    }
  }
  if (!fits) {
    fontSize = minFont
    lines = wrapText(value, font, fontSize, box.width)
  }
  /* 한 줄이 minFont 에서도 너비를 넘는 경우(공백 없는 긴 단어) */
  const widthOverflow =
    box.width != null && lines.some((ln) => font.widthOfTextAtSize(ln, fontSize) > box.width + FIT_EPS)
  const lineHeight = fontSize * MULTI_LINE_FACTOR
  const n = lines.length
  const baselines = lines.map((_, i) =>
    box.height != null
      ? box.bottom + box.height / 2 + ((n - 1) / 2 - i) * lineHeight - ink.center * fontSize
      : placement.y - i * lineHeight,
  )
  const align = placement.align === 'center' || placement.align === 'right' ? placement.align : 'left'
  const xs = lines.map((ln) => {
    if (box.width == null || align === 'left') return box.left
    const remain = box.width - font.widthOfTextAtSize(ln, fontSize)
    if (remain <= 0) return box.left
    return box.left + (align === 'center' ? remain / 2 : remain)
  })
  return {
    fontSize,
    drawLines: lines,
    lineHeight,
    baselines,
    xs,
    overflow: !fits || widthOverflow,
    maxLines: maxLinesAt(fontSize),
  }
}

function fail(fieldLabel, msg, fieldKey) {
  return {
    ok: false,
    message: `"${fieldLabel}" ${msg}`,
    fieldKey,
    fieldLabel,
    code: 'PDF_TEXT_OVERFLOW',
  }
}

/**
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {PDFFont} font
 * @param {number} fontSizePt
 * @param {import('../schema/fieldSpec.js').FieldSpec['placements'][number]} placement
 * @param {string} value
 */
export function placementTextFits(field, font, fontSizePt, placement, value) {
  const pv = resolvePlacementStampText(value, field, placement)
  if (!pv) return true
  if (field.fieldType === 'textarea') {
    return !computeMultilineStampPlan({ font, value: pv, placement, fontSizePt }).overflow
  }
  if (field.fieldType === 'text') {
    const wrapped = computeTextTypeStampPlan({ font, value: pv, placement, fontSizePt, field })
    return !wrapped.plan.overflow
  }
  return true
}

/**
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {PDFFont} font
 * @param {number} fontSizePt
 * @param {string} value
 */
export function computeMaxFittingPrefixLength(field, font, fontSizePt, value) {
  const s = String(value ?? '')
  if (!s.length) return 0
  let allFit = true
  for (const p of field.placements) {
    const pv = resolvePlacementStampText(s, field, p)
    if (!pv) continue
    if (!placementTextFits(field, font, fontSizePt, p, s)) {
      allFit = false
      break
    }
  }
  if (allFit) return s.length
  let lo = 0
  let hi = s.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    const prefix = s.slice(0, mid)
    let fits = true
    for (const p of field.placements) {
      if (!placementTextFits(field, font, fontSizePt, p, prefix)) {
        fits = false
        break
      }
    }
    if (fits) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {PDFFont} font
 * @param {number} fontSizePt
 * @param {string} value
 * @param {{ companyName?: string | null, documentKind?: 'claim' | 'consent' | null }} [ctx]
 */
export function buildTextOverflowProblem(field, font, fontSizePt, value, ctx = {}) {
  const raw = String(value ?? '')
  const userLabel = resolveClaimFieldUserLabel(field.fieldKey, field.label)
  const maxChars = computeMaxFittingPrefixLength(field, font, fontSizePt, raw)
  const currentChars = raw.length
  return {
    ok: false,
    code: 'PDF_TEXT_OVERFLOW',
    fieldKey: field.fieldKey,
    fieldLabel: userLabel,
    maxChars,
    currentChars,
    documentKind: ctx.documentKind ?? null,
    companyName: ctx.companyName ?? null,
    message: buildPdfOverflowUserMessage({
      companyName: ctx.companyName,
      documentKind: ctx.documentKind,
      fieldLabel: userLabel,
      maxChars,
      currentChars,
    }),
  }
}

/**
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {PDFFont} font
 * @param {number} fontSizePt
 * @param {string} value
 */
export function fieldTextLayoutFits(field, font, fontSizePt, value) {
  if (!value) return true
  if (field.fieldType !== 'text' && field.fieldType !== 'textarea') return true
  for (const p of field.placements) {
    const pv = resolvePlacementStampText(value, field, p)
    if (!pv) continue
    if (field.fieldType === 'text') {
      const wrapped = computeTextTypeStampPlan({ font, value: pv, placement: p, fontSizePt, field })
      if (wrapped.plan.overflow) return false
    } else if (!placementTextFits(field, font, fontSizePt, p, value)) {
      return false
    }
  }
  return true
}

/**
 * text: 한 줄 — 사각형 너비 안에서 minFont 까지 자동 축소해도 넘칠 때만 실패.
 * textarea: 사각형 너비·높이로 줄바꿈·축소해도 다 못 담을 때만 실패(내용을 자르지 않음).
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
  if (field.fieldType === 'text') {
    for (const p of field.placements) {
      const pv = resolvePlacementStampText(value, field, p)
      if (!pv) continue
      const wrapped = computeTextTypeStampPlan({ font, value: pv, placement: p, fontSizePt, field })
      if (wrapped.plan.overflow) {
        const userLabel = resolveClaimFieldUserLabel(field.fieldKey, lbl)
        return fail(
          userLabel,
          `값이 입력 영역(가로)을 초과했습니다. 최소 글자 크기에서도 들어가지 않으니 입력 내용을 줄여 주세요.`,
          field.fieldKey,
        )
      }
    }
    return { ok: true }
  }
  if (field.fieldType === 'textarea') {
    for (const p of field.placements) {
      const pv = resolvePlacementStampText(value, field, p)
      if (!pv) continue
      const plan = computeMultilineStampPlan({ font, value: pv, placement: p, fontSizePt })
      if (plan.overflow) {
        return fail(
          lbl,
          `값이 입력 영역(가로·세로)을 초과했습니다. 최소 글자 크기에서도 들어가지 않으니 입력 내용을 줄여 주세요.`,
          field.fieldKey,
        )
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
/**
 * @param {import('../schema/fieldSpec.js').FieldSpec[]} fields
 * @param {PDFFont} font
 * @param {Record<string, string>} normalizedValues
 * @param {Record<string, number>} fontSizeOverrides
 * @param {{ companyName?: string | null, documentKind?: 'claim' | 'consent' | null }} [ctx]
 */
export function assertAllTextLayoutsDetailed(fields, font, normalizedValues, fontSizeOverrides = {}, ctx = {}) {
  /** @type {Array<Record<string, unknown>>} */
  const problems = []
  for (const f of fields) {
    if (f.fieldType !== 'text' && f.fieldType !== 'textarea') continue
    const raw = normalizedValues[f.fieldKey] ?? ''
    if (!raw) continue
    const placement0 = f.placements[0]
    const baseFs = placement0?.fontSize ?? null
    const fsPt = effectiveFontSizePt(baseFs, fontSizeOverrides, f.fieldKey)
    if (fieldTextLayoutFits(f, font, fsPt, raw)) continue
    problems.push(buildTextOverflowProblem(f, font, fsPt, raw, ctx))
  }
  if (problems.length > 0) {
    return { ok: false, problems }
  }
  return { ok: true, problems: [] }
}

export function assertAllTextLayouts(fields, font, normalizedValues, fontSizeOverrides = {}) {
  const detailed = assertAllTextLayoutsDetailed(fields, font, normalizedValues, fontSizeOverrides)
  if (detailed.ok) return { ok: true }
  const first = detailed.problems[0]
  return {
    ok: false,
    message: first.message,
    fieldKey: first.fieldKey,
    fieldLabel: first.fieldLabel,
    code: first.code,
  }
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
  const detailed = await assertAllTextLayoutsWithEmbeddedFontDetailed(fields, normalizedValues, fontSizeOverrides)
  if (detailed.ok) return { ok: true }
  const first = detailed.problems[0]
  return {
    ok: false,
    message: first.message,
    fieldKey: first.fieldKey,
    fieldLabel: first.fieldLabel,
    code: first.code,
  }
}

/**
 * @param {import('../schema/fieldSpec.js').FieldSpec[]} fields
 * @param {Record<string, string>} normalizedValues
 * @param {Record<string, number>} fontSizeOverrides
 * @param {{ companyName?: string | null, documentKind?: 'claim' | 'consent' | null }} [ctx]
 */
export async function assertAllTextLayoutsWithEmbeddedFontDetailed(
  fields,
  normalizedValues,
  fontSizeOverrides = {},
  ctx = {},
) {
  const overrides = typeof fontSizeOverrides === 'object' && fontSizeOverrides != null ? fontSizeOverrides : {}
  const texts = fields.some(
    (f) =>
      (f.fieldType === 'text' || f.fieldType === 'textarea') &&
      String(normalizedValues[f.fieldKey] ?? '').length > 0,
  )
  if (!texts && Object.keys(overrides).length === 0) {
    return { ok: true, problems: [] }
  }

  const { PDFDocument } = await import('pdf-lib')
  const { embedKoreanFont } = await import('./fontProvider.js')
  const doc = await PDFDocument.create()
  const font = await embedKoreanFont(doc)
  return assertAllTextLayoutsDetailed(fields, font, normalizedValues, overrides, ctx)
}
