import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  birthdayAnniversaryMatchesPeriod,
  birthdayAnniversaryOccursInRange,
  listBirthdayAnniversaryOccurrencesInRange,
} from './customerBirthdayAnniversary.js'

describe('customerBirthdayAnniversary', () => {
  it('THIS_MONTH matches birthday by month/day not birth year', () => {
    assert.equal(birthdayAnniversaryMatchesPeriod('1990-07-16', 'THIS_MONTH', '2026-07-05'), true)
    assert.equal(birthdayAnniversaryMatchesPeriod('1990-08-01', 'THIS_MONTH', '2026-07-05'), false)
  })

  it('NEXT_MONTH at year boundary (December → January)', () => {
    assert.equal(birthdayAnniversaryMatchesPeriod('1988-01-03', 'NEXT_MONTH', '2026-12-15'), true)
    assert.equal(birthdayAnniversaryMatchesPeriod('1988-12-03', 'NEXT_MONTH', '2026-12-15'), false)
  })

  it('THIS_WEEK includes birthdays falling in the KST week range', () => {
    assert.equal(birthdayAnniversaryMatchesPeriod('1990-07-16', 'THIS_WEEK', '2026-07-13'), true)
    assert.equal(birthdayAnniversaryMatchesPeriod('1990-07-20', 'THIS_WEEK', '2026-07-13'), false)
  })

  it('Feb 29 only occurs in leap years (same as reminder annualOccurrences)', () => {
    assert.deepEqual(
      listBirthdayAnniversaryOccurrencesInRange('2000-02-29', '2025-01-01', '2025-12-31'),
      [],
    )
    assert.deepEqual(
      listBirthdayAnniversaryOccurrencesInRange('2000-02-29', '2024-02-01', '2024-02-29'),
      ['2024-02-29'],
    )
    assert.equal(birthdayAnniversaryOccursInRange('2000-02-29', '2024-02-28', '2024-02-28'), false)
  })
})