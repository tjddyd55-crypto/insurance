import assert from 'node:assert/strict'
import test from 'node:test'

import {
  extractExistenceFilters,
  normalizeAiSmsGroupCustomerQuery,
  normalizeInsuranceAgeOperators,
  normalizeInternationalAgeOperators,
  normalizeNextAgeDateWithinDays,
} from './normalizeAiSmsGroupQuery.js'
import { validateCustomerQueryAst } from '../../shared/ai-assistant/customer-query/validateCustomerQuery.js'

test('rewrites insuranceAge GTE/LTE into catalog BETWEEN and validates', () => {
  const normalized = normalizeInsuranceAgeOperators({
    logic: 'AND',
    filters: [
      { field: 'customer.insuranceAge', operator: 'GTE', value: 50, valueTo: null },
      { field: 'customer.gender', operator: 'EQ', value: 'MALE', valueTo: null },
    ],
    sort: [],
    limit: null,
    unsupportedField: null,
  })
  assert.equal(normalized.filters[0].operator, 'BETWEEN')
  assert.equal(normalized.filters[0].value, 50)
  assert.equal(normalized.filters[0].valueTo, 120)
  const validated = validateCustomerQueryAst(normalized)
  assert.equal(validated.ok, true)
  assert.equal(validated.ast.filters[0].operator, 'BETWEEN')
})

test('normalizeInternationalAgeOperators rewrites 만 50세 GTE into BETWEEN', () => {
  const normalized = normalizeInternationalAgeOperators({
    logic: 'AND',
    filters: [{ field: 'customer.internationalAge', operator: 'GTE', value: 50, valueTo: null }],
    sort: [],
    limit: null,
    unsupportedField: null,
  })
  assert.deepEqual(
  { op: normalized.filters[0].operator, from: normalized.filters[0].value, to: normalized.filters[0].valueTo },
    { op: 'BETWEEN', from: 50, to: 120 },
  )
  assert.equal(validateCustomerQueryAst(normalized).ok, true)
})

test('nextAgeDate EQ future day becomes BETWEEN today..end when NL says 일주일 남은', () => {
  const today = '2026-07-01'
  const eqDay = '2026-07-08'
  const rewritten = normalizeNextAgeDateWithinDays(
    {
      logic: 'AND',
      filters: [{ field: 'customer.nextAgeDate', operator: 'EQ', value: eqDay, valueTo: null }],
      sort: [],
      limit: null,
      unsupportedField: null,
    },
    '상령일이 일주일 남은 고객',
    today,
  )
  const f = rewritten.filters[0]
  assert.equal(f.operator, 'BETWEEN')
  assert.equal(f.value, today)
  assert.equal(f.valueTo, eqDay)
})

test('nextAgeDate BETWEEN today..today+7 preserved for N일 이내 wording', () => {
  const today = '2026-07-01'
  const end = '2026-07-08'
  const rewritten = normalizeNextAgeDateWithinDays(
    {
      logic: 'AND',
      filters: [{ field: 'customer.nextAgeDate', operator: 'BETWEEN', value: today, valueTo: end }],
      sort: [],
      limit: null,
      unsupportedField: null,
    },
    '상령일 7일 이내',
    today,
  )
  assert.deepEqual(rewritten.filters[0], { field: 'customer.nextAgeDate', operator: 'BETWEEN', value: today, valueTo: end })
})

test('birthdayAnniversary THIS_MONTH validates without expanding to full birth_date range', () => {
  const validated = validateCustomerQueryAst({
    logic: 'AND',
    filters: [{ field: 'customer.birthdayAnniversary', operator: 'PERIOD', value: 'THIS_MONTH', valueTo: null }],
    sort: [],
    limit: null,
    unsupportedField: null,
  })
  assert.equal(validated.ok, true)
  assert.equal(validated.ast.filters[0].value, 'THIS_MONTH')
  assert.equal(validated.ast.filters[0].valueTo, null)
})

test('normalizeAiSmsGroupCustomerQuery applies age and sangnyeong fixes together', () => {
  const out = normalizeAiSmsGroupCustomerQuery(
    {
      logic: 'AND',
      filters: [
        { field: 'customer.internationalAge', operator: 'GTE', value: 50, valueTo: null },
        { field: 'customer.nextAgeDate', operator: 'EQ', value: '2026-07-08', valueTo: null },
      ],
      sort: [],
      limit: null,
      unsupportedField: null,
    },
    { nlText: '만 50세 이상이고 상령일이 일주일 남은 고객', todayYmd: '2026-07-01' },
  )
  assert.equal(out.filters[0].operator, 'BETWEEN')
  assert.equal(out.filters[0].valueTo, 120)
  assert.equal(out.filters[1].operator, 'BETWEEN')
  assert.equal(out.filters[1].value, '2026-07-01')
})

test('extractExistenceFilters splits IS_NOT_NULL from the rest', () => {
  const split = extractExistenceFilters({
    logic: 'AND',
    filters: [
      { field: 'customer.businessNumber', operator: 'IS_NOT_NULL', value: null, valueTo: null },
      { field: 'customer.gender', operator: 'EQ', value: 'MALE', valueTo: null },
    ],
    sort: [],
    limit: null,
    unsupportedField: null,
  })
  assert.equal(split.existence.length, 1)
  assert.equal(split.existence[0].field, 'customer.businessNumber')
  assert.equal(split.customerQuery.filters.length, 1)
  assert.equal(split.customerQuery.filters[0].field, 'customer.gender')
})