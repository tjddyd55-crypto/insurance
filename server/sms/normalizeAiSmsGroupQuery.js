import { getKstDateString, addDaysToDateOnly } from '../../shared/dateTimeKst.js'

const INSURANCE_AGE_MAX = 120
const INTERNATIONAL_AGE_MAX = 120

function fieldKey(filter) {
  return String(filter?.semanticKey ?? filter?.field ?? '')
}

function isInsuranceAgeFilter(filter) {
  const key = fieldKey(filter)
  return key === 'customer.insuranceAge' || key === 'insuranceAge'
}

function isInternationalAgeFilter(filter) {
  const key = fieldKey(filter)
  return key === 'customer.internationalAge' || key === 'internationalAge'
}

function isNextAgeDateFilter(filter) {
  const key = fieldKey(filter)
  return key === 'customer.nextAgeDate' || key === 'nextAgeDate'
}

function normalizeAgeBetweenOperators(customerQuery, predicate, maxAge) {
  if (!customerQuery || !Array.isArray(customerQuery.filters)) return customerQuery
  return {
    ...customerQuery,
    filters: customerQuery.filters.map((filter) => {
      if (!predicate(filter)) return filter
      const op = String(filter.operator ?? '').toUpperCase()
      const n = Number(filter.value)
      if (!Number.isFinite(n)) return filter
      if (op === 'GTE') return { ...filter, operator: 'BETWEEN', value: n, valueTo: maxAge }
      if (op === 'GT') return { ...filter, operator: 'BETWEEN', value: n + 1, valueTo: maxAge }
      if (op === 'LTE') return { ...filter, operator: 'BETWEEN', value: 0, valueTo: n }
      if (op === 'LT') return { ...filter, operator: 'BETWEEN', value: 0, valueTo: n - 1 }
      return filter
    }),
  }
}

/**
 * Catalog insuranceAge operators are EQ/BETWEEN only.
 * @param {object | null} customerQuery
 */
export function normalizeInsuranceAgeOperators(customerQuery) {
  return normalizeAgeBetweenOperators(customerQuery, isInsuranceAgeFilter, INSURANCE_AGE_MAX)
}

export function normalizeInternationalAgeOperators(customerQuery) {
  return normalizeAgeBetweenOperators(customerQuery, isInternationalAgeFilter, INTERNATIONAL_AGE_MAX)
}

const WITHIN_DAYS_HINT =
  /(?:일주일|한\s*주|\d+\s*일)\s*(?:이내|남|안에)|상령일[^.]{0,24}(?:이내|남)|\d+\s*일\s*이내/

function sangnyeongWithinHint(nlText) {
  return WITHIN_DAYS_HINT.test(String(nlText ?? ''))
}

function asYmd(value) {
  const s = String(value ?? '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}

/**
 * "상령일 N일 이내/일주일 남은" → today..today+N (inclusive), not a single future day.
 * @param {object | null} customerQuery
 * @param {string} nlText
 * @param {string} [todayYmd]
 */
export function normalizeNextAgeDateWithinDays(customerQuery, nlText, todayYmd = getKstDateString()) {
  if (!customerQuery || !Array.isArray(customerQuery.filters) || !sangnyeongWithinHint(nlText)) {
    return customerQuery
  }
  const today = todayYmd
  return {
    ...customerQuery,
    filters: customerQuery.filters.map((filter) => {
      if (!isNextAgeDateFilter(filter)) return filter
      const op = String(filter.operator ?? '').toUpperCase()
      const end = asYmd(filter.value)
      if (!end) return filter
      if (op === 'BETWEEN' && filter.valueTo != null) {
        const from = asYmd(filter.value)
        const to = asYmd(filter.valueTo)
        if (from === today && to && to >= today) return filter
      }
      if (op === 'EQ' && end >= today) {
        return { ...filter, operator: 'BETWEEN', value: today, valueTo: end }
      }
      if (op === 'AFTER' && end === today) {
        const daysMatch = String(nlText).match(/(\d+)\s*일/)
        const days = daysMatch ? Number(daysMatch[1]) : 7
        if (Number.isFinite(days) && days > 0) {
          return { ...filter, operator: 'BETWEEN', value: today, valueTo: addDaysToDateOnly(today, days) }
        }
      }
      return filter
    }),
  }
}

/**
 * @param {object | null} customerQuery
 * @param {{ nlText?: string; todayYmd?: string }} [ctx]
 */
export function normalizeAiSmsGroupCustomerQuery(customerQuery, ctx = {}) {
  const todayYmd = ctx.todayYmd ?? getKstDateString()
  let q = normalizeInsuranceAgeOperators(customerQuery)
  q = normalizeInternationalAgeOperators(q)
  q = normalizeNextAgeDateWithinDays(q, ctx.nlText ?? '', todayYmd)
  return q
}

/**
 * @param {object | null} customerQuery
 */
export function extractExistenceFilters(customerQuery) {
  const filters = Array.isArray(customerQuery?.filters) ? customerQuery.filters : []
  const existence = []
  const rest = []
  for (const filter of filters) {
    const op = String(filter.operator ?? '').toUpperCase()
    if (op === 'IS_NULL' || op === 'IS_NOT_NULL' || op === 'IS_EMPTY' || op === 'IS_NOT_EMPTY') {
      existence.push({ ...filter, operator: op })
    } else {
      rest.push(filter)
    }
  }
  return {
    existence,
    customerQuery: customerQuery ? { ...customerQuery, filters: rest } : customerQuery,
  }
}