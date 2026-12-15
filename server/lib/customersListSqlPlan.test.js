import assert from 'node:assert/strict'
import test from 'node:test'
import pg from 'pg'
import {
  assertPgPlaceholdersMatchParams,
  buildCustomersListSqlPlan,
  normalizeCustomerListContractQuery,
} from './customersListSqlPlan.js'

const visFixture = {
  visClause: 'c.ga_id = $1 AND c.user_id = $2',
  visParams: [42, 'agent-user-1'],
  userId: 'agent-user-1',
  gaId: 42,
  limit: 100,
}

function planForQuery(query, options = {}) {
  const listQuery = normalizeCustomerListContractQuery(query)
  return buildCustomersListSqlPlan({
    ...visFixture,
    listQuery,
    offset: options.offset ?? 0,
    useOffset: options.useOffset ?? false,
  })
}

function assertPlanSql(plan) {
  assert.equal(plan.errors.length, 0)
  assertPgPlaceholdersMatchParams(plan.listSql, plan.listParams)
  assertPgPlaceholdersMatchParams(plan.countSql, plan.countParams)
}

test('normalizeCustomerListContractQuery — default CONTRACTED, ALL drops filter', () => {
  assert.equal(normalizeCustomerListContractQuery({}).contractStatus, 'CONTRACTED')
  assert.equal(normalizeCustomerListContractQuery({ contractStatus: '' }).contractStatus, 'CONTRACTED')
  assert.equal(normalizeCustomerListContractQuery({ contractStatus: 'ALL' }).contractStatus, undefined)
})

const matrix = [
  { name: 'default CONTRACTED', query: {} },
  { name: 'contractStatus ALL', query: { contractStatus: 'ALL' } },
  { name: 'UNCONTRACTED', query: { contractStatus: 'UNCONTRACTED' } },
  { name: 'ALL + appLinked=1', query: { contractStatus: 'ALL', appLinked: '1' } },
  { name: 'ALL + birthdayToday=1', query: { contractStatus: 'ALL', birthdayToday: '1' } },
  {
    name: 'UNCONTRACTED with offset',
    query: { contractStatus: 'UNCONTRACTED' },
    options: { useOffset: true, offset: 50 },
  },
]

for (const row of matrix) {
  test(`buildCustomersListSqlPlan placeholders — ${row.name}`, () => {
    const plan = planForQuery(row.query, row.options ?? {})
    assertPlanSql(plan)
  })
}

test('buildCustomersListSqlPlan — optional live EXPLAIN against local Postgres', async (t) => {
  const conn =
    process.env.DATABASE_URL ||
    process.env.PG_CONNECTION_STRING ||
    'postgresql://postgres:postgres@127.0.0.1:5432/postgres'
  const client = new pg.Client({ connectionString: conn, connectionTimeoutMillis: 1500 })
  try {
    await client.connect()
  } catch {
    t.skip('local Postgres not available')
    return
  }
  t.after(async () => {
    await client.end().catch(() => {})
  })

  const plan = planForQuery({ contractStatus: 'ALL', appLinked: '1' })
  await client.query(`EXPLAIN ${plan.countSql}`, plan.countParams)
})