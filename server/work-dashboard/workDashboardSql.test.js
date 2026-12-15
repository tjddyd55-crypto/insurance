import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildClaimRequestScopeWhere } from '../insurance-claim/claimRequestAccessScope.js'
import { buildCustomerCountQuery, resolveNextScheduleLabel } from './workDashboardSummaryService.js'

/**
 * @param {string} sql
 * @param {unknown[]} params
 */
function assertPgPlaceholdersMatchParams(sql, params) {
  const indices = [...String(sql).matchAll(/\$(\d+)/g)].map((m) => Number(m[1]))
  const max = indices.length ? Math.max(...indices) : 0
  assert.equal(
    params.length,
    max,
    `param count ${params.length} does not match highest placeholder $${max}`,
  )
  const used = new Set(indices)
  for (let i = 1; i <= max; i += 1) {
    assert.ok(used.has(i), `SQL references $${i} but placeholder index is skipped`)
  }
}

describe('work dashboard SQL placeholders', () => {
  it('customer contract count uses contiguous placeholders (own scope)', () => {
    const built = buildCustomerCountQuery(
      'c.ga_id = $1::int AND COALESCE(c.owner_user_id, c.user_id) = $2::text',
      [10, 'user-a'],
      { contractStatus: 'CONTRACTED' },
      'user-a',
    )
    assertPgPlaceholdersMatchParams(built.sql, built.params)
    assert.deepEqual(built.params, [10, 'user-a', 'CONTRACTED'])
  })

  it('app-linked count binds only app link user placeholder', () => {
    const built = buildCustomerCountQuery(
      'c.ga_id = $1::int AND COALESCE(c.owner_user_id, c.user_id) = $2::text',
      [10, 'user-a'],
      { contractStatus: 'ALL', appLinked: '1' },
      'user-a',
    )
    assertPgPlaceholdersMatchParams(built.sql, built.params)
    assert.equal(built.params.length, 3)
    assert.equal(built.params[2], 'user-a')
  })

  it('insurance claim draft scope uses $1/$2 only when params exist', () => {
    const scope = buildClaimRequestScopeWhere({
      user: { id: 'user-a', gaId: 10, customerAccess: 'own' },
    })
    const sql = `SELECT 1 WHERE r.ga_id = $1::int AND (${scope.clause})`
    assertPgPlaceholdersMatchParams(sql, scope.params)
  })

  it('blocked claim scope has no orphan placeholders in draft SQL', () => {
    const scope = buildClaimRequestScopeWhere({
      user: { id: 'user-a', gaId: 10, customerAccess: 'none' },
    })
    assert.equal(scope.params.length, 0)
  })
})

describe('resolveNextScheduleLabel', () => {
  it('formats upcoming timed events with KST clock', () => {
    const ymd = '2099-12-31'
    const label = resolveNextScheduleLabel(
      [{ startAt: `${ymd}T15:30:00+09:00`, allDay: false }],
      ymd,
    )
    assert.equal(label, '15:30')
  })

  it('falls back to all-day when timed events already passed', () => {
    const label = resolveNextScheduleLabel(
      [
        { startAt: '2020-01-01T08:00:00+09:00', allDay: false },
        { startAt: '2026-12-15', allDay: true },
      ],
      '2026-12-15',
    )
    assert.equal(label, '종일')
  })
})