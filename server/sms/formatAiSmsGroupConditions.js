import { getAiSemanticField } from '../../shared/ai-assistant/semanticDataCatalog.js'
import { CUSTOMER_QUERY_PERIOD_TOKENS } from '../../shared/ai-assistant/customer-query/customerQuerySchema.js'

const PERIOD_LABELS = Object.freeze({
  TODAY: '오늘',
  TOMORROW: '내일',
  THIS_WEEK: '이번 주',
  NEXT_WEEK: '다음 주',
  THIS_MONTH: '이번 달',
  NEXT_MONTH: '다음 달',
  LAST_30_DAYS: '최근 30일',
})

const OPERATOR_LABELS = Object.freeze({
  EQ: '일치',
  CONTAINS: '포함',
  IN: '목록',
  GT: '초과',
  GTE: '이상',
  LT: '미만',
  LTE: '이하',
  BETWEEN: '범위',
  BEFORE: '이전',
  AFTER: '이후',
  PERIOD: '기간',
  INCLUDES: '포함',
  EXCLUDES: '제외',
  IS_EMPTY: '미입력',
  IS_NOT_EMPTY: '입력됨',
  IS_NULL: '없음',
  IS_NOT_NULL: '있음',
})

function formatGenderValue(value) {
  const v = String(value ?? '').toLowerCase()
  if (v === 'male') return '남성'
  if (v === 'female') return '여성'
  return String(value ?? '')
}

function formatScalar(value) {
  if (value == null || value === '') return ''
  if (typeof value === 'boolean') return value ? '예' : '아니오'
  return String(value)
}

function formatFilterValue(filter) {
  const op = String(filter.operator ?? '').toUpperCase()
  const fieldKey = String(filter.semanticKey ?? filter.field ?? '')
  if (fieldKey === 'customer.medicalHistoryRecord') {
    return ''
  }
  if (
    (fieldKey === 'customer.insuranceAge' || fieldKey === 'insuranceAge' || fieldKey === 'customer.internationalAge' || fieldKey === 'internationalAge') &&
    op === 'BETWEEN'
  ) {
    const from = Number(filter.value)
    const to = Number(filter.valueTo)
    if (Number.isFinite(from) && to === 120) return `${from}세 이상`
    if (from === 0 && Number.isFinite(to)) return `${to}세 이하`
    if (Number.isFinite(from) && Number.isFinite(to)) return `${from}~${to}세`
  }
  if (fieldKey === 'customer.gender') {
    if (op === 'IN' && Array.isArray(filter.value)) {
      return filter.value.map(formatGenderValue).join(', ')
    }
    return formatGenderValue(filter.value)
  }
  if (op === 'PERIOD') {
    const token = String(filter.value ?? '').toUpperCase()
    if (PERIOD_LABELS[token]) return PERIOD_LABELS[token]
    if (filter.valueTo) return `${formatScalar(filter.value)} ~ ${formatScalar(filter.valueTo)}`
    return formatScalar(filter.value)
  }
  if (op === 'BETWEEN') {
    return `${formatScalar(filter.value)} ~ ${formatScalar(filter.valueTo)}`
  }
  if (op === 'IN' && Array.isArray(filter.value)) {
    return filter.value.join(', ')
  }
  return formatScalar(filter.value)
}

function formatSingleFilterLine(filter) {
  const semantic =
    getAiSemanticField(filter.semanticKey ?? filter.field) ??
    getAiSemanticField(filter.field)
  const label = semantic?.label ?? String(filter.field ?? '조건')
  const opLabel = OPERATOR_LABELS[String(filter.operator ?? '').toUpperCase()] ?? filter.operator
  const valueText = formatFilterValue(filter)
  const fieldKey = String(filter.semanticKey ?? filter.field ?? '')
  const isAgeRange =
    (fieldKey === 'customer.insuranceAge' ||
      fieldKey === 'insuranceAge' ||
      fieldKey === 'customer.internationalAge' ||
      fieldKey === 'internationalAge') &&
    String(filter.operator ?? '').toUpperCase() === 'BETWEEN' &&
    valueText
  if (fieldKey === 'customer.medicalHistoryRecord') {
    return '병력 미기재·미확인(기존 기록 기준)'
  }
  if (isAgeRange) {
    return `${label} ${valueText}`
  }
  if (opLabel === '없음' || opLabel === '있음' || opLabel === '미입력' || opLabel === '입력됨') {
    return `${label} ${opLabel}`
  }
  if (valueText) {
    return `${label} ${opLabel}: ${valueText}`
  }
  return `${label} ${opLabel}`
}

function formatFilterGroup(filters, wrapParens = false) {
  const inner = (filters ?? []).map(formatSingleFilterLine)
  if (!inner.length) return ''
  if (inner.length === 1) return inner[0]
  const joined = inner.join(' 그리고 ')
  return wrapParens ? `(${joined})` : joined
}

/**
 * @param {object[] | { filters?: object[]; anyOf?: { filters?: object[] }[] }} input
 * @param {{ ageBasisNote?: string | null }} [meta]
 */
export function formatAiSmsGroupConditionLines(input, meta = {}) {
  const filters = Array.isArray(input) ? input : input?.filters ?? []
  const anyOf = Array.isArray(input) ? [] : input?.anyOf ?? []
  const lines = []

  const rootText = formatFilterGroup(filters, false)
  if (rootText) lines.push(rootText)

  if (anyOf.length) {
  const orParts = anyOf
    .map((group) => formatFilterGroup(group?.filters ?? [], true))
    .filter(Boolean)
  if (orParts.length) {
    lines.push(orParts.join(' 또는 '))
  }
  }

  const note = String(meta.ageBasisNote ?? '').trim()
  if (note) {
    lines.push(`나이 기준: ${note}`)
  } else if (filters?.some((f) => String(f.semanticKey ?? f.field).includes('insuranceAge') || String(f.field).includes('insuranceAge'))) {
    lines.push('나이 기준: 보험나이')
  }
  return lines
}

/**
 * @param {object[] | { filters?: object[]; anyOf?: { filters?: object[] }[] }} filters
 * @param {string | null | undefined} suggestedName
 */
export function buildDefaultAiSmsGroupName(filters, suggestedName) {
  const trimmed = String(suggestedName ?? '').trim()
  if (trimmed) return trimmed.slice(0, 80)
  const lines = formatAiSmsGroupConditionLines(filters, {})
  if (!lines.length) return 'AI 그룹'
  return lines.slice(0, 2).join(' · ').slice(0, 80)
}

export function describeUnsupportedAiSmsConcept(concept) {
  const name = String(concept ?? '').trim() || '요청'
  return `현재 지원하지 않는 조건입니다: ${name}. 조건을 바꾸거나 나눠서 다시 시도해 주세요.`
}

export function listSupportedPeriodTokens() {
  return [...CUSTOMER_QUERY_PERIOD_TOKENS]
}