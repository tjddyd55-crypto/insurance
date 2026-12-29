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

export function normalizeDateValue(raw) {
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
  const iso = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/)
  if (iso) {
    const mm = iso[2].padStart(2, '0')
    const dd = iso[3].padStart(2, '0')
    return `${iso[1]}-${mm}-${dd}`
  }
  const digits = s.replace(/\D/g, '')
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  }
  if (digits.length === 6) {
    const yy = Number(digits.slice(0, 2))
    const year = yy <= 30 ? 2000 + yy : 1900 + yy
    return `${year}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`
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
      return normalizeDateValue(raw)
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