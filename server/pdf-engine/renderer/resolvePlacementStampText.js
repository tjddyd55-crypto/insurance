/**
 * placement 단위 스탬프 문자열 해석 (text / segments / digits).
 */

import { DATE_PARTS } from '../schema/textOutput.js'

/**
 * @param {string} value
 * @returns {{ year: string, month: string, day: string, hour: string, minute: string, second: string } | null}
 */
function parseDateTimeParts(value) {
  const digits = value.replace(/\D/g, '')
  if (digits.length >= 8) {
    const y = digits.slice(0, 4)
    const m = digits.slice(4, 6)
    const d = digits.slice(6, 8)
    let hour = '00'
    let minute = '00'
    let second = '00'
    if (digits.length >= 10) hour = digits.slice(8, 10)
    if (digits.length >= 12) minute = digits.slice(10, 12)
    if (digits.length >= 14) second = digits.slice(12, 14)
    return { year: y, month: m, day: d, hour, minute, second }
  }
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/)
  if (iso) {
    return {
      year: iso[1],
      month: iso[2],
      day: iso[3],
      hour: iso[4] ?? '00',
      minute: iso[5] ?? '00',
      second: iso[6] ?? '00',
    }
  }
  return null
}

/**
 * @param {string} fullValue
 * @param {import('../schema/fieldSpec.js').FieldSpec} field
 * @param {import('../schema/fieldSpec.js').FieldSpec['placements'][number]} placement
 * @returns {string}
 */
export function resolvePlacementStampText(fullValue, field, placement) {
  const textOutput = field.textOutput ?? { mode: 'text' }
  const mode = textOutput.mode ?? 'text'
  const raw = fullValue == null ? '' : String(fullValue)

  if (mode === 'text') {
    const hasMeta =
      placement.charIndex != null ||
      placement.sliceStart != null ||
      placement.sliceEnd != null ||
      placement.datePart != null
    if (!hasMeta) {
      return raw
    }
  }

  const digitsOnly = raw.replace(/\D/g, '')
  const useDigits = textOutput.valueKind !== 'any'

  if (placement.datePart && DATE_PARTS.includes(placement.datePart)) {
    const parts = parseDateTimeParts(raw)
    if (!parts) return ''
    let partVal = parts[placement.datePart] ?? ''
    if (placement.datePart === 'year') {
      const yearDigits = textOutput.yearDigits
      if (yearDigits === 2) {
        partVal = partVal.slice(-2)
      }
    }
    if (placement.charIndex != null && placement.charIndex >= 0) {
      return partVal[placement.charIndex] ?? ''
    }
    return partVal
  }

  if (mode === 'digits' || placement.charIndex != null) {
    const core = useDigits ? digitsOnly : raw.replace(/\s/g, '')
    const idx = placement.charIndex
    if (idx == null || idx < 0) {
      return mode === 'text' ? raw : ''
    }
    const align = textOutput.digitAlign ?? 'left'
    const slotCount = textOutput.digitCount ?? core.length
    if (align === 'right') {
      const offset = slotCount - core.length
      const srcIndex = idx - offset
      if (srcIndex < 0 || srcIndex >= core.length) return ''
      return core[srcIndex] ?? ''
    }
    if (idx >= core.length) return ''
    return core[idx] ?? ''
  }

  if (mode === 'segments' || placement.sliceStart != null || placement.sliceEnd != null) {
    const core = useDigits ? digitsOnly : raw
    const start = placement.sliceStart ?? 0
    const end = placement.sliceEnd ?? core.length
    if (start < 0 || end < start) return ''
    return core.slice(start, end)
  }

  return raw
}