import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertPgPlaceholdersMatchParams,
  buildCustomersListSqlPlan,
  normalizeCustomerListContractQuery,
} from './customersListSqlPlan.js'
import {
  buildCustomersListSqlPlanPre546,
  legacyCustomerListUseOffset,
} from './__legacy__/buildCustomersListSqlPlanPre546.js'

const visFixture = {
  visClause: 'c.ga_id = $1 AND c.user_id = $2',
  visParams: [42, 'agent-user-1'],
  userId: 'agent-user-1',
  gaId: 42,
}

/** @param {string} sql */
function squashSql(sql) {
  return sql.replace(/\s+/g, ' ').trim()
}

/**
 * @param {Record<string, unknown>} rawQuery
 */
function handlerLimit(rawQuery) {
  return Math.min(Math.max(Number(rawQuery.limit) || 500, 1), 2000)
}

/**
 * @param {Record<string, unknown>} rawQuery
 */
function plansForRawQuery(rawQuery) {
  const limit = handlerLimit(rawQuery)
  const useOffset = legacyCustomerListUseOffset(rawQuery)
  const offset = useOffset ? Number(rawQuery.offset ?? 0) : 0
  const legacy = buildCustomersListSqlPlanPre546({
    ...visFixture,
    rawQuery,
    limit,
    offset,
    useOffset,
  })
  const listQuery = normalizeCustomerListContractQuery(rawQuery)
  const modern = buildCustomersListSqlPlan({
    ...visFixture,
    listQuery,
    limit,
    offset,
    useOffset,
  })
  return { legacy, modern, useOffset }
}

/** @param {{ legacy: object, modern: object }} pair */
function assertLegacySqlEquivalence(pair) {
  assert.deepEqual(pair.modern.errors, pair.legacy.errors)
  if (pair.legacy.errors.length > 0) {
    return
  }
  assert.equal(squashSql(pair.modern.listSql), squashSql(pair.legacy.listSql))
  assert.equal(squashSql(pair.modern.countSql), squashSql(pair.legacy.countSql))
  assert.deepEqual(pair.modern.listParams, pair.legacy.listParams)
  assert.deepEqual(pair.modern.countParams, pair.legacy.countParams)
}

const SORT_VARIANTS = [
  '',
  'default',
  'created_desc',
  'name_asc',
  'last_consult_desc',
  'last_consult_asc',
  'no_consult_first',
  'next_contact_asc',
  'next_contact_desc',
  'overdue_follow_up_first',
]

const FOLLOW_UP_MODES = ['today', 'overdue', 'scheduled', 'needed', 'open', 'none']

const INFLOW_VALUES = ['', '소개', '__unset__']

/** @type {Record<string, unknown>[]} */
const legacyMatrix = []

legacyMatrix.push({})
legacyMatrix.push({ limit: '100' })
legacyMatrix.push({ contractStatus: 'CONTRACTED' })
legacyMatrix.push({ contractStatus: 'UNCONTRACTED' })

for (const sort of SORT_VARIANTS) {
  legacyMatrix.push(sort ? { sort } : {})
  legacyMatrix.push({ contractStatus: 'UNCONTRACTED', sort, offset: '0' })
}

legacyMatrix.push({ consultationFilter: 'none' })
legacyMatrix.push({ consultationFilter: 'has' })
legacyMatrix.push({
  consultationFilter: 'no_since',
  consultationCutoffDate: '2026-01-15',
})
legacyMatrix.push({ noConsultationSince: '2026-03-01' })
legacyMatrix.push({ consultationStatus: 'has_consultation' })
legacyMatrix.push({ consultationKeyword: '보험료' })
legacyMatrix.push({ consultationFrom: '2026-01-01', consultationTo: '2026-06-30' })

for (const inflowSource of INFLOW_VALUES) {
  if (inflowSource) {
    legacyMatrix.push({ inflowSource })
    legacyMatrix.push({ contractStatus: 'UNCONTRACTED', inflowSource, offset: '25' })
  }
}

for (const followUpFilter of FOLLOW_UP_MODES) {
  legacyMatrix.push({ followUpFilter })
  legacyMatrix.push({
    contractStatus: 'CONTRACTED',
    followUpFilter,
    nextContactFrom: '2026-02-01',
    nextContactTo: '2026-02-28',
  })
}

legacyMatrix.push({
  contractStatus: 'UNCONTRACTED',
  offset: '50',
  limit: '200',
  sort: 'name_asc',
  consultationFilter: 'none',
  followUpFilter: 'open',
})

legacyMatrix.push({
  contractStatus: 'CONTRACTED',
  inflowSource: 'DB수급',
  sort: 'last_consult_desc',
  consultationKeyword: '갱신',
})

for (const row of legacyMatrix) {
  const label = JSON.stringify(row)
  test(`legacy SQL equivalence — ${label}`, () => {
    const pair = plansForRawQuery(row)
    assertLegacySqlEquivalence(pair)
  })
}

test('legacy — invalid contractStatus ALL errors on pre-546 builder', () => {
  const pair = plansForRawQuery({ contractStatus: 'ALL' })
  assert.ok(pair.legacy.errors.length > 0)
  assert.equal(pair.modern.errors.length, 0)
})

const newParamMatrix = [
  { contractStatus: 'ALL' },
  { contractStatus: 'ALL', appLinked: '1' },
  { contractStatus: 'ALL', birthdayToday: '1' },
  { contractStatus: 'CONTRACTED', birthdayToday: '1' },
  { contractStatus: 'UNCONTRACTED', appLinked: '1', offset: '0' },
  {
    contractStatus: 'ALL',
    appLinked: '1',
    birthdayToday: '1',
    sort: 'name_asc',
    followUpFilter: 'today',
  },
]

for (const row of newParamMatrix) {
  test(`modern placeholders — new filters ${JSON.stringify(row)}`, () => {
    const pair = plansForRawQuery(row)
    assert.equal(pair.modern.errors.length, 0)
    assertPgPlaceholdersMatchParams(pair.modern.listSql, pair.modern.listParams)
    assertPgPlaceholdersMatchParams(pair.modern.countSql, pair.modern.countParams)
  })
}