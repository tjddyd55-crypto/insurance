import { resolveCustomerGenderForImport } from '../../../shared/customerGenderNormalize.js'

const EMPTY_PLACEHOLDERS = new Set([
  '없음',
  '-',
  '미상',
  '해당없음',
  'n/a',
  'na',
  'null',
  'unknown',
  '0',
])

export function cellToString(value) {
  if (value == null) {
    return ''
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE'
  }
  return String(value)
}

export function isEmptyPlaceholder(raw) {
  const s = cellToString(raw).trim()
  if (!s) {
    return true
  }
  return EMPTY_PLACEHOLDERS.has(s.toLowerCase())
}

export function normalizePhoneValue(raw) {
  let digits = cellToString(raw).replace(/\D/g, '')
  if (!digits) {
    return ''
  }
  if (digits.length === 10 && digits.startsWith('10')) {
    digits = `0${digits}`
  }
  if (digits.length === 11 && digits.startsWith('010')) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
  }
  if (digits.length >= 10) {
    return digits
  }
  return cellToString(raw).trim()
}

export function normalizeSsnValue(raw) {
  const digits = cellToString(raw).replace(/\D/g, '')
  if (digits.length < 7) {
    return cellToString(raw).trim()
  }
  if (digits.length === 13) {
    return `${digits.slice(0, 6)}-${digits.slice(6)}`
  }
  return digits
}

export function excelSerialToIso(n) {
  if (!Number.isFinite(n)) {
    return ''
  }
  const utc = Math.round((n - 25569) * 86400 * 1000)
  const d = new Date(utc)
  if (Number.isNaN(d.getTime())) {
    return ''
  }
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Calendar guard for parsed y/m/d. Month 1–12, day 1–31 (no leap-year depth).
 * @param {number} year
 * @param {number} month
 * @param {number} day
 */
export function isPlausibleCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) {
    return false
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return false
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return false
  }
  return true
}

function formatIsoDate(year, month, day) {
  if (!isPlausibleCalendarDate(year, month, day)) {
    return ''
  }
  const y = String(year)
  const m = String(month).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** @typedef {'birth' | 'renewal' | 'general'} DateFieldPurpose */

/**
 * Two-digit year expansion with pivot.
 * Birth: future calendar years roll to 19xx (birth cannot be in the future).
 * Renewal: only years far beyond plausible renewal horizon roll to 19xx.
 * @param {number} yy 0–99
 * @param {DateFieldPurpose} [purpose]
 */
export function expandTwoDigitYear(yy, purpose = 'general') {
  const now = new Date()
  const currentYear = now.getFullYear()
  let year = yy <= 30 ? 2000 + yy : 1900 + yy
  if (purpose === 'renewal') {
    const farFutureCutoff = currentYear + 25
    if (year > farFutureCutoff) {
      year -= 100
    }
    return year
  }
  if (year > currentYear) {
    year -= 100
  }
  return year
}

/**
 * Slash/dash dates: YYYY-M-D, M/D/YYYY, M/D/YY, D/M/YYYY when first segment > 12.
 * When both first segments are <= 12, assume M/D (Korean Excel US-style export default).
 */
function purposeFromFieldKey(fieldKey) {
  if (fieldKey === 'birthDate') {
    return /** @type {DateFieldPurpose} */ ('birth')
  }
  if (fieldKey === 'renewalDate') {
    return /** @type {DateFieldPurpose} */ ('renewal')
  }
  return 'general'
}

const ENGLISH_MONTH_TO_NUMBER = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

function parseEnglishMonthDayYear(s, purpose) {
  const match = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{2,4})(?:\s.*)?$/i)
  if (!match) {
    return ''
  }
  const day = Number(match[1])
  const month = ENGLISH_MONTH_TO_NUMBER[match[2].toLowerCase()]
  if (!month) {
    return ''
  }
  const yearRaw = match[3]
  const year =
    yearRaw.length === 4 ? Number(yearRaw) : expandTwoDigitYear(Number(yearRaw), purpose)
  return formatIsoDate(year, month, day)
}

function parseSlashDateWithOptionalTime(s, purpose) {
  const match = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\s*(?:AM|PM))?)?\s*$/i,
  )
  if (!match) {
    return ''
  }
  const a = Number(match[1])
  const b = Number(match[2])
  const yearRaw = match[3]
  const year =
    yearRaw.length === 4 ? Number(yearRaw) : expandTwoDigitYear(Number(yearRaw), purpose)

  let month
  let day
  if (a > 12 && b <= 12) {
    day = a
    month = b
  } else if (b > 12 && a <= 12) {
    month = a
    day = b
  } else {
    month = a
    day = b
  }
  return formatIsoDate(year, month, day)
}

function parseDelimitedDateString(s, purpose = 'general') {
  const korean = s.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/)
  if (korean) {
    return formatIsoDate(Number(korean[1]), Number(korean[2]), Number(korean[3]))
  }

  const dottedYFirst = s.match(/^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\s*\.?\s*$/)
  if (dottedYFirst) {
    return formatIsoDate(Number(dottedYFirst[1]), Number(dottedYFirst[2]), Number(dottedYFirst[3]))
  }

  const isoDatePrefix = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].+)?$/i)
  if (isoDatePrefix) {
    return formatIsoDate(Number(isoDatePrefix[1]), Number(isoDatePrefix[2]), Number(isoDatePrefix[3]))
  }

  const yFirst = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/)
  if (yFirst) {
    return formatIsoDate(Number(yFirst[1]), Number(yFirst[2]), Number(yFirst[3]))
  }

  const slashWithTime = parseSlashDateWithOptionalTime(s, purpose)
  if (slashWithTime) {
    return slashWithTime
  }

  const englishMonth = parseEnglishMonthDayYear(s, purpose)
  if (englishMonth) {
    return englishMonth
  }

  const partsMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/)
  if (!partsMatch) {
    return ''
  }
  const a = Number(partsMatch[1])
  const b = Number(partsMatch[2])
  const yearRaw = partsMatch[3]
  const year =
    yearRaw.length === 4 ? Number(yearRaw) : expandTwoDigitYear(Number(yearRaw), purpose)

  let month
  let day
  if (a > 12 && b <= 12) {
    day = a
    month = b
  } else if (b > 12 && a <= 12) {
    month = a
    day = b
  } else {
    month = a
    day = b
  }
  return formatIsoDate(year, month, day)
}

function parseDigitsOnlyDate(digits, purpose = 'general') {
  if (digits.length === 8) {
    const y = Number(digits.slice(0, 4))
    const m = Number(digits.slice(4, 6))
    const d = Number(digits.slice(6, 8))
    if (isPlausibleCalendarDate(y, m, d)) {
      return formatIsoDate(y, m, d)
    }
    return ''
  }
  if (digits.length === 6) {
    const yy = Number(digits.slice(0, 2))
    const year = expandTwoDigitYear(yy, purpose)
    const m = Number(digits.slice(2, 4))
    const d = Number(digits.slice(4, 6))
    return formatIsoDate(year, m, d)
  }
  return ''
}

/**
 * @param {unknown} raw
 * @param {{ warnings?: string[], fieldKey?: string }} [options]
 */
export function normalizeDateValue(raw, options) {
  const warnings = options?.warnings
  const purpose = purposeFromFieldKey(options?.fieldKey ?? '')
  const pushWarn = (msg) => {
    if (warnings) {
      warnings.push(msg)
    }
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatIsoDate(raw.getFullYear(), raw.getMonth() + 1, raw.getDate())
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const fromSerial = excelSerialToIso(raw)
    if (fromSerial) {
      return fromSerial
    }
  }
  const s = cellToString(raw).trim()
  if (!s || isEmptyPlaceholder(s)) {
    return ''
  }

  const delimited = parseDelimitedDateString(s, purpose)
  if (delimited) {
    return delimited
  }

  if (/[/-]/.test(s) || /년/.test(s) || /\d{4}\s*\./.test(s)) {
    pushWarn(`날짜 형식을 해석하지 못했습니다: ${s.slice(0, 40)}`)
    return ''
  }

  const digits = s.replace(/\D/g, '')
  const fromDigits = parseDigitsOnlyDate(digits, purpose)
  if (fromDigits) {
    return fromDigits
  }
  if (digits.length === 6 || digits.length === 8) {
    pushWarn(`날짜 형식을 해석하지 못했습니다: ${s.slice(0, 40)}`)
  }
  return ''
}

export function normalizeGenderDisplay(genderRaw, ssn) {
  const res = resolveCustomerGenderForImport(genderRaw, ssn)
  if (!res.ok || !res.gender) {
    return ''
  }
  return res.gender === 'male' ? '남' : '여'
}

export function normalizeYnTriState(raw) {
  const s = cellToString(raw).trim().toUpperCase()
  if (['Y', 'YES', 'TRUE', '예', '1'].includes(s)) {
    return 'Y'
  }
  if (['FALSE', 'N', 'NO', '아니오', '0'].includes(s)) {
    return 'N'
  }
  return ''
}

export function stripHeightWeight(raw) {
  const s = cellToString(raw).trim()
  if (!s || isEmptyPlaceholder(s)) {
    return ''
  }
  const num = s.replace(/cm|kg|CM|KG|\s/g, '')
  if (/^\d+(\.\d+)?$/.test(num)) {
    return num
  }
  return s
}

/**
 * @param {string} key
 * @param {unknown} raw
 * @param {string} [ssnForGender]
 */
export function normalizeFieldByKey(key, raw, ssnForGender = '') {
  if (isEmptyPlaceholder(raw)) {
    return ''
  }
  switch (key) {
    case 'phone':
      return normalizePhoneValue(raw)
    case 'ssn':
      return normalizeSsnValue(raw)
    case 'birthDate':
    case 'renewalDate':
      return normalizeDateValue(raw, { fieldKey: key })
    case 'gender':
      return normalizeGenderDisplay(raw, ssnForGender)
    case 'smsOptOut':
    case 'isDriver':
      return normalizeYnTriState(raw)
    case 'height':
    case 'weight':
      return stripHeightWeight(raw)
    case 'accountNumber':
    case 'businessNumber':
    case 'importKey':
      return cellToString(raw).trim()
    default:
      return cellToString(raw).trim()
  }
}