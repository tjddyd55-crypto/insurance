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
    const r = await pool.query(`SELECT (${sql})::text AS next FROM (SELECT $1::date birth_date, NULL::date next_age_date, NULL::text ssn) c`, [birth,today])
    const expected = formatLocalYmd(calculateInsuranceAgeFromBirthDate(local(birth),local(today)).maturityDate)
    assert.equal(r.rows[0].next, expected, `${birth} on ${today}`)
  }
  const sql = buildCustomerNextAgeDateSql('c', "DATE '2026-12-08'")
  const r = await pool.query(`SELECT (${sql})::text AS next FROM (SELECT NULL::date birth_date, DATE '2020-07-15' next_age_date, NULL::text ssn) c`)
  assert.equal(r.rows[0].next, '2027-07-15')
  for (const [ssn,birth,stored,today,expected] of [
    ['0002293',null,'2027-09-01','2028-02-29','2028-08-29'],
    ['8601151','1986-10-15','2026-07-15','2026-12-08','2027-07-15'],
    ['9902311','1986-10-15',null,'2026-12-08','2027-04-15'],
  ]) {
    const expr=buildCustomerNextAgeDateSql('c','$4::date')
    const result=await pool.query(`SELECT (${expr})::text AS next FROM (SELECT $1::text ssn,$2::date birth_date,$3::date next_age_date) c`,[ssn,birth,stored,today])
    assert.equal(result.rows[0].next,expected)
  }
  console.log('PASS: 13 PostgreSQL/UI maturity date comparisons')
} finally { await pool.end() }
