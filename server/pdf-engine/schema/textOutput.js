/**
 * 텍스트 필드 출력 모드 — 청구 PDF 1단계 (text / segments / digits).
 * placement 메타와 필드 단위 textOutput 설정을 정규화·검증한다.
 */

export const TEXT_OUTPUT_MODES = Object.freeze(['text', 'segments', 'digits'])

export const DIGIT_ALIGN_VALUES = Object.freeze(['left', 'right'])

export const DATE_PARTS = Object.freeze(['year', 'month', 'day', 'hour', 'minute', 'second'])

const MAX_DIGIT_SLOTS = 32
const MAX_EXTRA_GAP_PT = 200

/**
 * @typedef {{
 *   mode: 'text' | 'segments' | 'digits',
 *   digitCount?: number | null,
 *   digitAlign?: 'left' | 'right',
 *   gapAfterIndex?: number | null,
 *   extraGapPt?: number | null,
 *   segmentPreset?: string | null,
 *   valueKind?: 'digits_only' | 'any',
 *   minLength?: number | null,
 *   maxLength?: number | null,
 * }} TextOutputConfig
 */

/**
 * @typedef {{
 *   charIndex?: number | null,
 *   sliceStart?: number | null,
 *   sliceEnd?: number | null,
 *   datePart?: string | null,
 * }} PlacementPrintMeta
 */

function toIntOrNull(value) {
  if (value == null || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return null
  return Math.floor(n)
}

/**
 * @param {unknown} raw
 * @returns {TextOutputConfig}
 */
export function normalizeTextOutput(raw) {
  if (raw == null) {
    return { mode: 'text' }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('textOutput 은 객체여야 합니다.')
  }
  const src = /** @type {Record<string, unknown>} */ (raw)
  const modeRaw = typeof src.mode === 'string' ? src.mode.trim().toLowerCase() : 'text'
  const mode = TEXT_OUTPUT_MODES.includes(modeRaw) ? modeRaw : 'text'

  const digitCountRaw = toIntOrNull(src.digitCount)
  const digitCount =
    digitCountRaw == null ? null : Math.max(1, Math.min(MAX_DIGIT_SLOTS, digitCountRaw))

  const alignRaw = typeof src.digitAlign === 'string' ? src.digitAlign.trim().toLowerCase() : 'left'
  const digitAlign = DIGIT_ALIGN_VALUES.includes(alignRaw) ? alignRaw : 'left'

  const gapAfterIndexRaw = toIntOrNull(src.gapAfterIndex)
  const gapAfterIndex =
    gapAfterIndexRaw == null ? null : Math.max(-1, Math.min(MAX_DIGIT_SLOTS - 1, gapAfterIndexRaw))

  const extraGapPtRaw = toIntOrNull(src.extraGapPt)
  const extraGapPt =
    extraGapPtRaw == null ? null : Math.max(0, Math.min(MAX_EXTRA_GAP_PT, extraGapPtRaw))

  const segmentPreset =
    typeof src.segmentPreset === 'string' && src.segmentPreset.trim()
      ? src.segmentPreset.trim().slice(0, 40)
      : null

  const valueKindRaw = typeof src.valueKind === 'string' ? src.valueKind.trim().toLowerCase() : ''
  const valueKind = valueKindRaw === 'any' ? 'any' : 'digits_only'

  const minLengthRaw = toIntOrNull(src.minLength)
  const maxLengthRaw = toIntOrNull(src.maxLength)
  const minLength = minLengthRaw == null ? null : Math.max(0, minLengthRaw)
  const maxLength = maxLengthRaw == null ? null : Math.max(0, maxLengthRaw)

  const yearDigitsRaw = toIntOrNull(src.yearDigits)
  const yearDigits =
    yearDigitsRaw === 2 || yearDigitsRaw === 4 ? yearDigitsRaw : yearDigitsRaw == null ? null : null

  const out = /** @type {TextOutputConfig} */ ({ mode })
  if (mode === 'digits') {
    if (digitCount == null) {
      throw new Error('digits 모드에는 digitCount 가 필요합니다.')
    }
    out.digitCount = digitCount
    out.digitAlign = digitAlign
    if (gapAfterIndex != null) out.gapAfterIndex = gapAfterIndex
    if (extraGapPt != null) out.extraGapPt = extraGapPt
    out.valueKind = valueKind
    if (minLength != null) out.minLength = minLength
    if (maxLength != null) out.maxLength = maxLength
  }
  if (mode === 'segments') {
    if (segmentPreset) out.segmentPreset = segmentPreset
    out.valueKind = valueKind
    if (yearDigits != null) out.yearDigits = yearDigits
    if (minLength != null) out.minLength = minLength
    if (maxLength != null) out.maxLength = maxLength
  }
  return out
}

/**
 * placement 에서 출력 메타만 추출·정규화 (좌표 필드는 normalizePlacement 가 처리).
 *
 * @param {Record<string, unknown>} src
 * @returns {PlacementPrintMeta}
 */
export function readPlacementPrintMeta(src) {
  /** @type {PlacementPrintMeta & { maskBackground?: boolean, autoShrink?: boolean, minFontSize?: number, maxLines?: number }} */
  const meta = {}
  if (src.maskBackground === true) {
    meta.maskBackground = true
  }
  if (src.autoShrink === true) {
    meta.autoShrink = true
  }
  const minFontSize = toIntOrNull(src.minFontSize)
  if (minFontSize != null && minFontSize > 0) {
    meta.minFontSize = minFontSize
  }
  const maxLines = toIntOrNull(src.maxLines)
  if (maxLines != null && maxLines > 0) {
    meta.maxLines = maxLines
  }
  const charIndex = toIntOrNull(src.charIndex)
  if (charIndex != null && charIndex >= 0) {
    meta.charIndex = charIndex
  }
  const sliceStart = toIntOrNull(src.sliceStart)
  const sliceEnd = toIntOrNull(src.sliceEnd)
  if (sliceStart != null && sliceStart >= 0) meta.sliceStart = sliceStart
  if (sliceEnd != null && sliceEnd >= 0) meta.sliceEnd = sliceEnd

  const datePartRaw = typeof src.datePart === 'string' ? src.datePart.trim().toLowerCase() : ''
  if (DATE_PARTS.includes(datePartRaw)) {
    meta.datePart = datePartRaw
  }
  return meta
}

/**
 * @param {import('./fieldSpec.js').FieldSpec} field
 */
export function validateTextOutputField(field) {
  if (field.fieldType !== 'text' && field.fieldType !== 'textarea') {
    return
  }
  const textOutput = field.textOutput ?? { mode: 'text' }
  if (textOutput.mode === 'text') {
    return
  }
  const placements = field.placements ?? []
  if (placements.length === 0) {
    throw new Error(`"${field.label}" (${field.fieldKey}): ${textOutput.mode} 모드에는 placement 가 필요합니다.`)
  }

  if (textOutput.mode === 'digits') {
    const count = textOutput.digitCount
    if (count == null || count < 1) {
      throw new Error(`"${field.label}": digitCount 가 올바르지 않습니다.`)
    }
    if (placements.length !== count) {
      throw new Error(
        `"${field.label}": digits 모드는 placement ${count}개가 필요합니다 (현재 ${placements.length}개).`,
      )
    }
    const seen = new Set()
    for (const p of placements) {
      const idx = p.charIndex
      if (idx == null || idx < 0 || idx >= count) {
        throw new Error(`"${field.label}": charIndex 가 0~${count - 1} 범위여야 합니다.`)
      }
      if (seen.has(idx)) {
        throw new Error(`"${field.label}": charIndex ${idx} 가 중복되었습니다.`)
      }
      seen.add(idx)
    }
    for (let i = 0; i < count; i += 1) {
      if (!seen.has(i)) {
        throw new Error(`"${field.label}": charIndex ${i} placement 가 없습니다.`)
      }
    }
  }

  if (textOutput.mode === 'segments') {
    for (const p of placements) {
      const hasSlice = p.sliceStart != null || p.sliceEnd != null
      const hasDate = p.datePart != null
      const hasChar = p.charIndex != null
      if (!hasSlice && !hasDate && !hasChar) {
        throw new Error(
          `"${field.label}": segments 모드 placement 에 sliceStart/sliceEnd, datePart, charIndex 중 하나가 필요합니다.`,
        )
      }
    }
  }
}

/**
 * @param {string} rawValue
 * @param {TextOutputConfig} textOutput
 * @returns {{ ok: true, normalized: string } | { ok: false, error: string }}
 */
export function validateTextOutputRuntimeValue(rawValue, textOutput) {
  if (!textOutput || textOutput.mode === 'text') {
    return { ok: true, normalized: rawValue == null ? '' : String(rawValue) }
  }
  const str = rawValue == null ? '' : String(rawValue).trim()
  const digitsOnly = str.replace(/\D/g, '')
  const core = textOutput.valueKind === 'digits_only' ? digitsOnly : str.replace(/\s/g, '')

  if (textOutput.minLength != null && core.length < textOutput.minLength) {
    return { ok: false, error: `값 길이가 최소 ${textOutput.minLength}자보다 짧습니다.` }
  }
  if (textOutput.maxLength != null && core.length > textOutput.maxLength) {
    return { ok: false, error: `값 길이가 최대 ${textOutput.maxLength}자를 초과했습니다.` }
  }

  if (textOutput.mode === 'digits' && textOutput.digitCount != null) {
    if (core.length > textOutput.digitCount) {
      return {
        ok: false,
        error: `숫자 ${core.length}자리는 칸 수 ${textOutput.digitCount}를 초과합니다 (잘라내지 않습니다).`,
      }
    }
  }
  return { ok: true, normalized: textOutput.valueKind === 'digits_only' ? digitsOnly : str }
}