import { resolveCustomerQueryPeriod } from './ai-assistant/customer-query/resolvePeriodToken.js'

/**
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @returns {string | null}
 */
export function birthdayAnniversaryYmdOrNull(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null
  }
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function asYmd(raw) {
  const text = String(raw ?? '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null
}

/**
 * Matches smsAutomationPreviewService month/day anniversary semantics (KST calendar dates).
 * @param {string | null | undefined} birthYmd
 * @param {string} fromYmd
 * @param {string} toYmd
 * @returns {string[]}
 */
export function listBirthdayAnniversaryOccurrencesInRange(birthYmd, fromYmd, toYmd) {
  const ymd = asYmd(birthYmd)
  if (!ymd || fromYmd > toYmd) {
    return []
  }
  const month = Number(ymd.slice(5, 7))
  const day = Number(ymd.slice(8, 10))
  const fromYear = Number(fromYmd.slice(0, 4))
  const toYear = Number(toYmd.slice(0, 4))
  const dates = []
  for (let year = fromYear; year <= toYear; year += 1) {
    const occurrence = birthdayAnniversaryYmdOrNull(year, month, day)
    if (occurrence && occurrence >= fromYmd && occurrence <= toYmd) {
      dates.push(occurrence)
    }
  }
  return dates
}

/**
 * @param {string | null | undefined} birthYmd
 * @param {string} fromYmd
 * @param {string} toYmd
 */
export function birthdayAnniversaryOccursInRange(birthYmd, fromYmd, toYmd) {
  return listBirthdayAnniversaryOccurrencesInRange(birthYmd, fromYmd, toYmd).length > 0
}

const BIRTHDAY_ANNIVERSARY_PERIODS = new Set(['THIS_MONTH', 'NEXT_MONTH', 'THIS_WEEK', 'NEXT_WEEK'])

/**
 * @param {string} periodToken
 * @param {string} [todayYmd]
 */
export function resolveBirthdayAnniversaryPeriodRange(periodToken, todayYmd) {
  const token = String(periodToken ?? '').trim().toUpperCase()
  if (!BIRTHDAY_ANNIVERSARY_PERIODS.has(token)) {
    return null
  }
  return resolveCustomerQueryPeriod(token, todayYmd)
}

/**
 * @param {string | null | undefined} birthYmd
 * @param {string} periodToken
 * @param {string} [todayYmd]
 */
export function birthdayAnniversaryMatchesPeriod(birthYmd, periodToken, todayYmd) {
  const range = resolveBirthdayAnniversaryPeriodRange(periodToken, todayYmd)
  if (!range) {
    return false
  }
  return birthdayAnniversaryOccursInRange(birthYmd, range.from, range.to)
}