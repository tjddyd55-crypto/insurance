import { addDaysToDateOnly, diffDateOnlyDays, formatDateOnly } from '../../shared/dateTimeKst.js'
import { getAiSemanticField, getAiSemanticFieldByQueryKey } from '../../shared/ai-assistant/semanticDataCatalog.js'

const EXPLICIT_CALENDAR_IN_SOURCE =
  /\d{4}\s*년|\d{4}[-/.]\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일/

export function sourceTextHasExplicitCalendarDate(sourceText) {
  return EXPLICIT_CALENDAR_IN_SOURCE.test(String(sourceText ?? ''))
}

function semanticFieldIsDate(filter) {
  const key = String(filter?.semanticKey ?? filter?.field ?? '').trim()
  const semantic = getAiSemanticField(key) ?? getAiSemanticFieldByQueryKey(key)
  const qType = semantic?.query?.type ?? semantic?.valueType
  return qType === 'date' || qType === 'datetime'
}

function isAbsoluteYmd(value) {
  const s = formatDateOnly(value)
  return Boolean(s)
}

function isPeriodToken(value) {
  const s = String(value ?? '').trim().toUpperCase()
  return s.startsWith('THIS_') || s.startsWith('LAST_') || s.startsWith('NEXT_') || s === 'TODAY'
}

function mapFilterRelativeStorage(filter, sourceText, parsedAtYmd) {
  if (!semanticFieldIsDate(filter)) {
    return filter
  }
  const op = String(filter.operator ?? '').toUpperCase()
  if (isPeriodToken(filter.value) || isPeriodToken(filter.valueTo)) {
    return filter
  }
  if (sourceTextHasExplicitCalendarDate(sourceText)) {
    return filter
  }

  const next = { ...filter }
  let changed = false

  if (isAbsoluteYmd(filter.value) && filter.relativeDays == null) {
    const offset = diffDateOnlyDays(filter.value, parsedAtYmd)
    if (offset != null) {
      next.relativeDays = offset
      delete next.value
      changed = true
    }
  }
  if (isAbsoluteYmd(filter.valueTo) && filter.relativeDaysTo == null) {
    const offsetTo = diffDateOnlyDays(filter.valueTo, parsedAtYmd)
    if (offsetTo != null) {
      next.relativeDaysTo = offsetTo
      delete next.valueTo
      changed = true
    }
  }

  if (op === 'BETWEEN' && changed && next.relativeDays != null && next.relativeDaysTo != null) {
    return next
  }
  if (changed) {
    return next
  }
  return filter
}

function mapQueryFilters(customerQuery, mapper) {
  if (!customerQuery || typeof customerQuery !== 'object') {
    return customerQuery
  }
  const filters = Array.isArray(customerQuery.filters)
    ? customerQuery.filters.map((f) => mapper(f))
    : []
  const anyOf = Array.isArray(customerQuery.anyOf)
    ? customerQuery.anyOf.map((group) => ({
        ...group,
        filters: Array.isArray(group.filters) ? group.filters.map((f) => mapper(f)) : [],
      }))
    : []
  return { ...customerQuery, filters, anyOf }
}

/**
 * 절대 YYYY-MM-DD 날짜 필터를 parsedAtYmd 기준 상대 일수로 저장한다.
 * @param {object | null} customerQuery
 * @param {string} sourceText
 * @param {string} parsedAtYmd
 */
export function convertAbsoluteDatesToRelativeForStorage(customerQuery, sourceText, parsedAtYmd) {
  const parsedAt = formatDateOnly(parsedAtYmd)
  if (!parsedAt) {
    return customerQuery
  }
  return mapQueryFilters(customerQuery, (filter) =>
    mapFilterRelativeStorage(filter, sourceText, parsedAt),
  )
}

function resolveFilterRelativeExecution(filter, todayYmd) {
  if (filter.relativeDays == null && filter.relativeDaysTo == null) {
    return filter
  }
  const today = formatDateOnly(todayYmd)
  if (!today) {
    return filter
  }
  const next = { ...filter }
  if (filter.relativeDays != null) {
    next.value = addDaysToDateOnly(today, Number(filter.relativeDays))
    delete next.relativeDays
  }
  if (filter.relativeDaysTo != null) {
    next.valueTo = addDaysToDateOnly(today, Number(filter.relativeDaysTo))
    delete next.relativeDaysTo
  }
  return next
}

/**
 * 저장된 relativeDays* 를 todayYmd 기준 절대 날짜로 복원한다.
 * @param {object | null} customerQuery
 * @param {string} todayYmd
 */
export function resolveRelativeDatesInCustomerQuery(customerQuery, todayYmd) {
  return mapQueryFilters(customerQuery, (filter) => resolveFilterRelativeExecution(filter, todayYmd))
}