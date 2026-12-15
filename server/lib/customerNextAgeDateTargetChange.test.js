import assert from 'node:assert/strict'
import test from 'node:test'
import { matchesCustomerTargetFilters } from '../../shared/customerTargetFilters.js'
import { buildCustomerStructuredFilterSql } from './customerStructuredListFilters.js'

const local = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

const sampleRow = {
  ssn: '8601151',
  birth_date: '1986-01-15',
  gender: 'male',
  next_age_date: '2020-07-15',
  insurance_age: 50,
}

test('target sangnyeong membership changes when reference today advances past maturity', () => {
  const filters = { gender: 'all', sangnyeongDays: 0, insuranceAgeFrom: null, insuranceAgeTo: null }
  const onMaturity = matchesCustomerTargetFilters(sampleRow, filters, local('2026-07-15'))
  const afterMaturity = matchesCustomerTargetFilters(sampleRow, filters, local('2026-07-16'))
  assert.equal(onMaturity, true)
  assert.equal(afterMaturity, false)
})

test('structured list nextAgeDate BETWEEN compiles SSOT with KST today default', () => {
  const built = buildCustomerStructuredFilterSql(
    [{ field: 'nextAgeDate', operator: 'BETWEEN', value: '2026-07-01', valueTo: '2026-07-31' }],
    { userPlaceholder: '$1', gaPlaceholder: '$2', paramStart: 3 },
  )
  const sql = built.whereFragments.join(' ')
  assert.match(sql, /MIN\(candidate\)/)
  assert.doesNotMatch(sql, /c\.next_age_date\s*(>=|<=)/)
  assert.match(sql, /Asia\/Seoul/)
})