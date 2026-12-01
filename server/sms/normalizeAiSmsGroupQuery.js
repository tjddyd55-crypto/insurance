const INSURANCE_AGE_MAX = 120

function fieldKey(filter) {
  return String(filter?.semanticKey ?? filter?.field ?? '')
}

function isInsuranceAgeFilter(filter) {
  const key = fieldKey(filter)
  return key === 'customer.insuranceAge' || key === 'insuranceAge'
}

/**
 * Catalog insuranceAge operators are EQ/BETWEEN only.
 * Rewrite GTE/GT/LTE/LT into BETWEEN so "50세 이상" / "40대" 구간이 거절되지 않는다.
 * @param {object | null} customerQuery
 */
export function normalizeInsuranceAgeOperators(customerQuery) {
  if (!customerQuery || !Array.isArray(customerQuery.filters)) return customerQuery
  return {
    ...customerQuery,
    filters: customerQuery.filters.map((filter) => {
      if (!isInsuranceAgeFilter(filter)) return filter
      const op = String(filter.operator ?? '').toUpperCase()
      const n = Number(filter.value)
      if (!Number.isFinite(n)) return filter
      if (op === 'GTE') return { ...filter, operator: 'BETWEEN', value: n, valueTo: INSURANCE_AGE_MAX }
      if (op === 'GT') return { ...filter, operator: 'BETWEEN', value: n + 1, valueTo: INSURANCE_AGE_MAX }
      if (op === 'LTE') return { ...filter, operator: 'BETWEEN', value: 0, valueTo: n }
      if (op === 'LT') return { ...filter, operator: 'BETWEEN', value: 0, valueTo: n - 1 }
      return filter
    }),
  }
}

/**
 * 만나이 is not in the existing catalog (보험나이 only).
 * 생일 월일 기념일 (이번 달/주 생일) is not the same as birthDate calendar PERIOD.
 * @param {string} text
 * @returns {{ code: string, message: string, unsupportedField?: string } | null}
 */
export function detectUnsupportedAiSmsAgeOrBirthday(text) {
  const raw = String(text ?? '')
  const mentionsManAge = /만\s*나이|만나이/.test(raw)
  const mentionsInsuranceAge = /보험\s*나이|보험나이/.test(raw)
  if (mentionsManAge && !mentionsInsuranceAge) {
    return {
      code: 'UNSUPPORTED_FIELD',
      unsupportedField: '만나이',
      message:
        '만나이(만 나이) 조건은 기존 검색 카탈로그에 없습니다. 보험나이 기준으로 다시 입력해 주세요.',
    }
  }

  const birthdayAnniversary =
    /(?:이번\s*달|다음\s*달|이번\s*주|다음\s*주).{0,12}생일|생일.{0,12}(?:이번\s*달|다음\s*달|이번\s*주|다음\s*주)/.test(
      raw,
    )
  if (birthdayAnniversary) {
    return {
      code: 'UNSUPPORTED_FIELD',
      unsupportedField: '생일(월일 기념일)',
      message:
        '이번 달·다음 달·이번 주 생일(매년 반복되는 월일)은 기존 검색 카탈로그에서 지원하지 않습니다. 생년월일 전체 날짜 조건으로는 잘못된 결과가 나와 검색하지 않았습니다.',
    }
  }
  return null
}

/**
 * Catalog query.operators sometimes omit IS_NULL/IS_NOT_NULL even though the
 * generic engine supports them (e.g. businessNumber "정보가 있는").
 * Split those filters out so the shared validator does not reject them.
 * @param {object | null} customerQuery
 */
export function extractExistenceFilters(customerQuery) {
  const filters = Array.isArray(customerQuery?.filters) ? customerQuery.filters : []
  const existence = []
  const rest = []
  for (const filter of filters) {
    const op = String(filter.operator ?? '').toUpperCase()
    if (op === 'IS_NULL' || op === 'IS_NOT_NULL') {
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
