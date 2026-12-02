import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { validateCustomerQueryAst } from './validateCustomerQuery.js'
import { resolveCustomerQueryPeriod } from './resolvePeriodToken.js'
import { buildGenericCustomerSemanticFilterSql } from '../../../server/ai-assistant/query-engine/genericCustomerQueryEngine.js'

describe('customer query engine', () => {
  it('validates gender filter', () => {
    const r = validateCustomerQueryAst({
      logic: 'AND',
      filters: [{ field: 'gender', operator: 'EQ', value: 'FEMALE', valueTo: null }],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(r.ok, true)
    assert.equal(r.ast.filters[0].value, 'female')
  })

  it('rejects unknown field', () => {
    const r = validateCustomerQueryAst({
      logic: 'AND',
      filters: [{ field: 'bloodType', operator: 'EQ', value: 'O', valueTo: null }],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'UNKNOWN_FIELD')
  })

  it('unsupported field token', () => {
    const r = validateCustomerQueryAst({
      logic: 'AND',
      filters: [],
      sort: [],
      limit: 20,
      unsupportedField: 'bloodType',
    })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'UNSUPPORTED_FIELD')
  })

  it('rejects invalid operator for gender', () => {
    const r = validateCustomerQueryAst({
      logic: 'AND',
      filters: [{ field: 'gender', operator: 'CONTAINS', value: 'FEMALE', valueTo: null }],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'INVALID_OPERATOR')
  })

  it('compiles multiple filters to SQL fragments', () => {
    const validated = validateCustomerQueryAst({
      logic: 'AND',
      filters: [
        { field: 'gender', operator: 'EQ', value: 'FEMALE', valueTo: null },
        { field: 'labels', operator: 'INCLUDES', value: 'VIP', valueTo: null },
        { field: 'address', operator: 'CONTAINS', value: '서울', valueTo: null },
      ],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(validated.ok, true)
    const sql = buildGenericCustomerSemanticFilterSql(validated.ast.filters, {
      userPlaceholder: '$5',
      gaPlaceholder: '$6',
      paramStart: 7,
    })
    assert.equal(sql.whereFragments.length, 1)
    assert.match(sql.whereFragments.join(' '), /c\.gender/)
    assert.match(sql.whereFragments.join(' '), /customer_custom_fields/)
  })

  it('period token resolves THIS_MONTH', () => {
    const r = resolveCustomerQueryPeriod('THIS_MONTH', '2026-10-05')
    assert.equal(r?.from, '2026-10-01')
    assert.equal(r?.to, '2026-10-31')
  })

  it('rejects sql injection in string value', () => {
    const r = validateCustomerQueryAst({
      logic: 'AND',
      filters: [{ field: 'name', operator: 'CONTAINS', value: "'; DROP TABLE customers;--", valueTo: null }],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(r.ok, true)
    const sql = buildGenericCustomerSemanticFilterSql(r.ast.filters, {
      userPlaceholder: '$1',
      gaPlaceholder: '$2',
      paramStart: 3,
    })
    assert.equal(sql.params[0], "%'; DROP TABLE customers;--%")
  })


  it('validates boolean and additional base fields', () => {
    const result = validateCustomerQueryAst({
      logic: 'AND',
      filters: [
        { field: 'isDriver', operator: 'EQ', value: true, valueTo: null },
        { field: 'carYear', operator: 'EQ', value: '2022', valueTo: null },
      ],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(result.ok, true)
    assert.equal(result.ast.filters[0].value, true)
  })

  it('rejects root logic OR without rewriting query', () => {
    const raw = {
      logic: 'OR',
      filters: [
        { field: 'customer.gender', operator: 'EQ', value: 'MALE', valueTo: null },
        { field: 'customer.insuranceAge', operator: 'GTE', value: 40, valueTo: null },
      ],
      anyOf: [],
      sort: [],
      limit: 20,
      unsupportedField: null,
    }
    const r = validateCustomerQueryAst(raw)
    assert.equal(r.ok, false)
    assert.equal(r.code, 'INVALID_VALUE')
    assert.match(r.message, /조건 해석에 실패했습니다/)
    assert.equal('ast' in r, false)
  })

  it('validates anyOf OR groups', () => {
    const result = validateCustomerQueryAst({
      logic: 'AND',
      filters: [{ field: 'customer.phone', operator: 'IS_EMPTY', value: null, valueTo: null }],
      anyOf: [
        {
          filters: [
            { field: 'customer.gender', operator: 'EQ', value: 'MALE', valueTo: null },
          ],
        },
        {
          filters: [
            { field: 'customer.gender', operator: 'EQ', value: 'FEMALE', valueTo: null },
          ],
        },
      ],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(result.ok, true, result.message)
    assert.equal(result.ast.anyOf.length, 2)
  })

  it('validates medicalHistoryRecord NOT_RECORDED only', () => {
    const ok = validateCustomerQueryAst({
      logic: 'AND',
      filters: [
        { field: 'customer.medicalHistoryRecord', operator: 'EQ', value: 'NOT_RECORDED', valueTo: null },
      ],
      anyOf: [],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(ok.ok, true, ok.message)
    const bad = validateCustomerQueryAst({
      logic: 'AND',
      filters: [
        { field: 'customer.medicalHistoryRecord', operator: 'EQ', value: 'RECORDED', valueTo: null },
      ],
      anyOf: [],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(bad.ok, false)
  })

  it('knows sensitive CRM fields but refuses AI query until explicitly enabled', () => {
    const result = validateCustomerQueryAst({
      logic: 'AND',
      filters: [{ field: 'medical', operator: 'CONTAINS', value: '고혈압', valueTo: null }],
      sort: [],
      limit: 20,
      unsupportedField: null,
    })
    assert.equal(result.ok, false)
    assert.equal(result.code, 'UNSUPPORTED_FIELD')
  })
})
