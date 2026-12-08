// Read-only local PostgreSQL cross-check; never mutates customer records.
import assert from 'node:assert/strict'
import pg from 'pg'
import { buildCustomerNextAgeDateSql } from '../server/lib/customerNextAgeDateSql.js'
import { calculateInsuranceAgeFromBirthDate, formatLocalYmd } from '../shared/customerInsuranceMetrics.js'
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const cases = [
  ['1986-01-15', '2026-07-14'], ['1986-01-15', '2026-07-15'],
  ['1986-01-15', '2026-12-08'], ['1986-10-15', '2026-02-01'],
  ['1986-10-15', '2026-04-15'], ['1986-10-15', '2026-10-15'],
  ['1986-08-31', '2026-12-31'], ['2000-02-29', '2027-02-28'],
  ['2000-02-29', '2028-02-29'],
]
const local = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d) }
try {
  for (const [birth,today] of cases) {
    const sql = buildCustomerNextAgeDateSql('c', '$2::date')
    const r = await pool.query(`SELECT (${sql})::text AS next FROM (SELECT $1::date birth_date, NULL::date next_age_date) c`, [birth,today])
    const expected = formatLocalYmd(calculateInsuranceAgeFromBirthDate(local(birth),local(today)).maturityDate)
    assert.equal(r.rows[0].next, expected, `${birth} on ${today}`)
  }
  const sql = buildCustomerNextAgeDateSql('c', "DATE '2026-12-08'")
  const r = await pool.query(`SELECT (${sql})::text AS next FROM (SELECT NULL::date birth_date, DATE '2020-07-15' next_age_date) c`)
  assert.equal(r.rows[0].next, '2027-07-15')
  console.log('PASS: 10 PostgreSQL/UI maturity date comparisons')
} finally { await pool.end() }
