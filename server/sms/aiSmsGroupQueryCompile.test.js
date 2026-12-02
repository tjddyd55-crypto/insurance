import assert from 'node:assert/strict'
import test from 'node:test'

import { validateCustomerQueryAst } from '../../shared/ai-assistant/customer-query/validateCustomerQuery.js'
import { buildGenericCustomerQueryFilterSql } from '../ai-assistant/query-engine/genericCustomerQueryEngine.js'

const CTX = {
  userPlaceholder: '$5',
  gaPlaceholder: '$6',
  paramStart: 7,
}

test('OR 괄호 + AND 혼합 SQL 구조', () => {
  const validated = validateCustomerQueryAst({
    logic: 'AND',
    filters: [],
    anyOf: [
      {
        filters: [
          { field: 'customer.gender', operator: 'EQ', value: 'MALE', valueTo: null },
          { field: 'customer.internationalAge', operator: 'BETWEEN', value: 40, valueTo: 120 },
        ],
      },
      {
        filters: [
          { field: 'customer.gender', operator: 'EQ', value: 'FEMALE', valueTo: null },
          { field: 'customer.internationalAge', operator: 'BETWEEN', value: 50, valueTo: 120 },
        ],
      },
    ],
    sort: [],
    limit: 20,
    unsupportedField: null,
  })
  assert.equal(validated.ok, true)
  const built = buildGenericCustomerQueryFilterSql(validated.ast, CTX)
  const sql = built.whereFragments.join(' ')
  assert.match(sql, /\(/)
  assert.match(sql, / OR /)
  assert.match(sql, / AND /)
  assert.equal(built.whereFragments.length, 1)
})

test('연락처 IS_EMPTY SQL', () => {
  const built = buildGenericCustomerQueryFilterSql(
    {
      filters: [{ field: 'customer.phone', operator: 'IS_EMPTY', value: null, valueTo: null }],
      anyOf: [],
    },
    CTX,
  )
  assert.match(built.whereFragments.join(' '), /COALESCE\(TRIM\(c\.phone/)
})

test('자동차 정보 IS_EMPTY SQL', () => {
  const built = buildGenericCustomerQueryFilterSql(
    {
      filters: [{ field: 'customer.vehicleProfile', operator: 'IS_EMPTY', value: null, valueTo: null }],
      anyOf: [],
    },
    CTX,
  )
  const sql = built.whereFragments.join(' ')
  assert.match(sql, /customer_cars/)
  assert.match(sql, /c\.car_number/)
  assert.match(sql, /NOT \(/)
})

test('가시성 AND 조건은 상위 search 쿼리에서 분리 유지', () => {
  const built = buildGenericCustomerQueryFilterSql(
    {
      filters: [{ field: 'customer.gender', operator: 'EQ', value: 'male', valueTo: null }],
      anyOf: [],
    },
    CTX,
  )
  const sql = built.whereFragments.join(' ')
  assert.doesNotMatch(sql, /deleted_at/)
  assert.doesNotMatch(sql, /visibility_scope/)
})