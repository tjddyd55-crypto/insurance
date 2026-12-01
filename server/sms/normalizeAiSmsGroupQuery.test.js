import assert from 'node:assert/strict'
import test from 'node:test'

import {
  detectUnsupportedAiSmsAgeOrBirthday,
  extractExistenceFilters,
  normalizeInsuranceAgeOperators,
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

test('40대-style BETWEEN 40-49 already valid', () => {
  const validated = validateCustomerQueryAst({
    logic: 'AND',
    filters: [{ field: 'customer.insuranceAge', operator: 'BETWEEN', value: 40, valueTo: 49 }],
    sort: [],
    limit: null,
    unsupportedField: null,
  })
  assert.equal(validated.ok, true)
})

test('explicit 만나이 is unsupported; 보험나이 is allowed', () => {
  const man = detectUnsupportedAiSmsAgeOrBirthday('만나이 60세 이상 고객들만 그룹 만들어줘')
  assert.equal(man?.unsupportedField, '만나이')
  const insurance = detectUnsupportedAiSmsAgeOrBirthday('보험나이 60세 이상 고객들만 그룹 만들어줘')
  assert.equal(insurance, null)
})

test('이번 달 생일 anniversary is unsupported', () => {
  const hit = detectUnsupportedAiSmsAgeOrBirthday('이번 달 생일인 고객들 그룹 만들어줘')
  assert.equal(hit?.unsupportedField, '생일(월일 기념일)')
  const week = detectUnsupportedAiSmsAgeOrBirthday('이번 주 생일자들만 묶어줘')
  assert.equal(week?.unsupportedField, '생일(월일 기념일)')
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
