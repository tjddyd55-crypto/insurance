import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { buildCustomerBirthdayAnniversarySql } from './customerBirthdayAnniversarySql.js'

describe('buildCustomerBirthdayAnniversarySql', () => {
  it('THIS_MONTH uses month extract only', () => {
    const built = buildCustomerBirthdayAnniversarySql(
      { operator: 'PERIOD', value: 'THIS_MONTH' },
      { birthDateColumn: 'c.birth_date', paramStart: 3, todayYmd: '2026-07-05' },
    )
    assert.match(built.fragment, /EXTRACT\(MONTH FROM c\.birth_date\)/)
    assert.deepEqual(built.params, [7])
    assert.equal(built.nextIdx, 4)
  })

  it('NEXT_MONTH at December uses month 1', () => {
    const built = buildCustomerBirthdayAnniversarySql(
      { operator: 'PERIOD', value: 'NEXT_MONTH' },
      { birthDateColumn: 'c.birth_date', paramStart: 1, todayYmd: '2026-12-15' },
    )
    assert.deepEqual(built.params, [1])
  })

  it('THIS_WEEK builds leap-year Feb 29 branch and bounded date range', () => {
    const built = buildCustomerBirthdayAnniversarySql(
      { operator: 'PERIOD', value: 'THIS_WEEK' },
      { birthDateColumn: 'c.birth_date', paramStart: 5, todayYmd: '2026-07-13' },
    )
    assert.match(built.fragment, /make_date/)
    assert.match(built.fragment, /2, 29/)
    assert.ok(built.params.length >= 3)
    const from = built.params[0]
    const to = built.params[1]
    assert.match(from, /^\d{4}-\d{2}-\d{2}$/)
    assert.match(to, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(from <= to)
  })
})