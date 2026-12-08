import assert from 'node:assert/strict'
import test from 'node:test'

import {
  convertAbsoluteDatesToRelativeForStorage,
  resolveRelativeDatesInCustomerQuery,
  sourceTextHasExplicitCalendarDate,
} from './aiSmsGroupRelativeDates.js'

test('sourceTextHasExplicitCalendarDate — 연·월일 패턴', () => {
  assert.equal(sourceTextHasExplicitCalendarDate('자동차보험 만기 30일 이내'), false)
  assert.equal(sourceTextHasExplicitCalendarDate('2026년 3월 5일 만기'), true)
  assert.equal(sourceTextHasExplicitCalendarDate('3월 5일 상담'), true)
})

test('상대 일수 저장 후 다른 기준일에 BETWEEN 복원', () => {
  const customerQuery = {
    logic: 'AND',
    filters: [
      {
        field: 'customer.primaryCarRenewalDate',
        operator: 'BETWEEN',
        value: '2026-12-08',
        valueTo: '2027-01-07',
      },
    ],
    anyOf: [],
  }
  const stored = convertAbsoluteDatesToRelativeForStorage(
    customerQuery,
    '자동차보험 만기 30일 이내 고객',
    '2026-12-08',
  )
  assert.equal(stored.filters[0].relativeDays, 0)
  assert.equal(stored.filters[0].relativeDaysTo, 30)
  assert.equal(stored.filters[0].value, undefined)

  const resolved = resolveRelativeDatesInCustomerQuery(stored, '2026-12-20')
  assert.equal(resolved.filters[0].value, '2026-12-20')
  assert.equal(resolved.filters[0].valueTo, '2027-01-19')
})

test('원문에 명시 달력 날짜가 있으면 절대 날짜 유지', () => {
  const customerQuery = {
    filters: [
      {
        field: 'customer.primaryCarRenewalDate',
        operator: 'BETWEEN',
        value: '2026-12-08',
        valueTo: '2027-01-07',
      },
    ],
    anyOf: [],
  }
  const stored = convertAbsoluteDatesToRelativeForStorage(customerQuery, '2026년 12월 8일부터', '2026-12-08')
  assert.equal(stored.filters[0].value, '2026-12-08')
  assert.equal(stored.filters[0].relativeDays, undefined)
})