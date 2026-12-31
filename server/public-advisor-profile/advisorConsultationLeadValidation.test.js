import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ADVISOR_CONSULTATION_LEAD_WRITE_STATUSES,
  countAdvisorConsultationLeadBuckets,
  deleteAdvisorConsultationLeadForOwner,
  listAdvisorConsultationLeadsForOwner,
  normalizeAdvisorConsultationLeadStatus,
  parseAdvisorConsultationLeadListFilter,
  parseAdvisorConsultationLeadStatus,
  patchAdvisorConsultationLeadForOwner,
} from './advisorConsultationLeadService.js'
import { registerAdvisorConsultationLeadsApi } from './registerAdvisorConsultationLeadsApi.js'

const LEAD = '35133a0b-1e0c-4e24-aef0-501373a8618e'
const OWNER = '5c2d72a2-7b4d-4b5f-a505-81d5e5018e87'
const OTHER_USER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

function fakePool(initialRows = [{ id: LEAD, advisor_user_id: OWNER, status: 'checked' }]) {
  const calls = []
  const rows = initialRows.map((row) => ({ ...row }))
  const queryImpl = async (text, values) => {
      calls.push({ text, values })
      if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') {
        return { rowCount: 0, rows: [] }
      }
      if (text.includes('DELETE FROM advisor_consultation_leads')) {
        const idx = rows.findIndex(
          (row) =>
            String(row.id).toLowerCase() === String(values?.[0] ?? '').toLowerCase() &&
            row.advisor_user_id === values?.[1],
        )
        if (idx < 0) return { rowCount: 0, rows: [] }
        const [hit] = rows.splice(idx, 1)
        return { rowCount: 1, rows: [{ id: hit.id }] }
      }
      if (text.includes('DELETE FROM notifications')) {
        return { rowCount: 1, rows: [] }
      }
      if (text.includes('DELETE FROM notification_push_outbox')) {
        return { rowCount: 1, rows: [] }
      }
      if (text.includes('UPDATE advisor_consultation_leads')) {
        const leadId = values?.[values.length - 2]
        const userId = values?.[values.length - 1]
        const idx = rows.findIndex((row) => row.id === leadId && row.advisor_user_id === userId)
        if (idx < 0) return { rowCount: 0, rows: [] }
        const nextStatus = values?.[0]
        rows[idx] = { ...rows[idx], status: nextStatus }
        return { rowCount: 1, rows: [rows[idx]] }
      }
      if (text.includes('COUNT(*)')) {
        return {
          rowCount: 1,
          rows: [{
            total: rows.length,
            new_count: rows.filter((r) => !['checked', 'completed'].includes(String(r.status ?? '').trim().toLowerCase())).length,
            checked_count: rows.filter((r) => ['checked', 'completed'].includes(String(r.status ?? '').trim().toLowerCase())).length,
          }],
        }
      }
      const leadId = values?.[0]
      const userId = values?.[1]
      const hit = rows.find((row) => row.id === leadId && row.advisor_user_id === userId)
      if (text.includes('WHERE id = $1 AND advisor_user_id = $2')) {
        return { rowCount: hit ? 1 : 0, rows: hit ? [hit] : [] }
      }
      return { rowCount: rows.length, rows }
    }
  return {
    calls,
    query: queryImpl,
    async connect() {
      return {
        query: queryImpl,
        release() {},
      }
    },
  }
}

function harness(pool, { userId = OWNER } = {}) {
  const routes = {}
  const router = {
    get: (path, _auth, handler) => {
      routes[`GET ${path}`] = handler
    },
    patch: (path, _auth, handler) => {
      routes[`PATCH ${path}`] = handler
    },
    delete: (path, _auth, handler) => {
      routes[`DELETE ${path}`] = handler
    },
  }
  const dbErrors = []
  registerAdvisorConsultationLeadsApi(router, {
    pool,
    requireAuth: () => {},
    handleDbError: (error, req, res) => {
      dbErrors.push({ error, req })
      res.status(500).json({ success: false, message: 'DB_ERROR' })
    },
  })
  const call = async (key, { id, body, query, user } = {}) => {
    const out = { status: 200, body: undefined, ended: false }
    const res = {
      status(code) {
        out.status = code
        return this
      },
      json(payload) {
        out.body = payload
        out.ended = true
        return this
      },
    }
    await routes[key](
      {
        user: user === null ? undefined : { id: user ?? userId },
        params: { id },
        body,
        query: query ?? {},
      },
      res,
    )
    return out
  }
  return { call, dbErrors }
}

test('write statuses are new|checked; completed maps on read and legacy write', () => {
  assert.deepEqual(ADVISOR_CONSULTATION_LEAD_WRITE_STATUSES, ['new', 'checked'])
  assert.equal(normalizeAdvisorConsultationLeadStatus('completed'), 'checked')
  assert.equal(normalizeAdvisorConsultationLeadStatus('checked'), 'checked')
  assert.equal(normalizeAdvisorConsultationLeadStatus('new'), 'new')
  assert.equal(parseAdvisorConsultationLeadStatus('completed'), 'checked')
  for (const s of ['new', 'checked']) assert.equal(parseAdvisorConsultationLeadStatus(s), s)
  for (const bad of ['garbage', 'deleted', 'NEW', 'Checked', ' new', '', 1, true, {}, [], null, undefined]) {
    assert.equal(parseAdvisorConsultationLeadStatus(bad), null, `rejects ${JSON.stringify(bad)}`)
  }
})

test('list filter parsing', () => {
  assert.equal(parseAdvisorConsultationLeadListFilter(undefined), null)
  assert.equal(parseAdvisorConsultationLeadListFilter('all'), null)
  assert.equal(parseAdvisorConsultationLeadListFilter('new'), 'new')
  assert.equal(parseAdvisorConsultationLeadListFilter('checked'), 'checked')
  assert.equal(parseAdvisorConsultationLeadListFilter('bogus'), 'invalid')
})

test('patch: valid statuses update; garbage is invalid_status; revert to new clears timestamps', async () => {
  for (const status of ['new', 'checked']) {
    const pool = fakePool([{ id: LEAD, advisor_user_id: OWNER, status }])
    const r = await patchAdvisorConsultationLeadForOwner(pool, OWNER, LEAD, { status })
    assert.equal(r.ok, true)
    assert.match(pool.calls.at(-1).text, /UPDATE advisor_consultation_leads/)
    assert.equal(pool.calls.at(-1).values[0], status)
  }
  const poolLegacy = fakePool([{ id: LEAD, advisor_user_id: OWNER, status: 'completed' }])
  const legacyWrite = await patchAdvisorConsultationLeadForOwner(poolLegacy, OWNER, LEAD, { status: 'completed' })
  assert.equal(legacyWrite.ok, true)
  assert.equal(poolLegacy.calls.at(-1).values[0], 'checked')

  const poolNew = fakePool([{ id: LEAD, advisor_user_id: OWNER, status: 'checked' }])
  await patchAdvisorConsultationLeadForOwner(poolNew, OWNER, LEAD, { status: 'new' })
  assert.match(poolNew.calls.at(-1).text, /checked_at = NULL/)
  assert.match(poolNew.calls.at(-1).text, /completed_at = NULL/)

  for (const status of ['garbage', 'deleted', 'NEW', 42]) {
    const pool = fakePool()
    assert.deepEqual(await patchAdvisorConsultationLeadForOwner(pool, OWNER, LEAD, { status }), { ok: false, code: 'invalid_status' })
    assert.equal(pool.calls.length, 0, 'no DB write for invalid status')
  }
})

test('delete uses canonical RETURNING id for notification and push cleanup', async () => {
  const uppercaseInput = LEAD.toUpperCase()
  const pool = fakePool([{ id: LEAD, advisor_user_id: OWNER, status: 'new' }])
  const ok = await deleteAdvisorConsultationLeadForOwner(pool, OWNER, uppercaseInput)
  assert.equal(ok.ok, true)
  const notificationDelete = pool.calls.find((c) => c.text.includes('DELETE FROM notifications'))
  assert.deepEqual(notificationDelete.values[2], LEAD.toLowerCase())
  const pushDelete = pool.calls.find((c) => c.text.includes('DELETE FROM notification_push_outbox'))
  assert.equal(pushDelete.values[2], `advisor-consultation-lead:${LEAD.toLowerCase()}:${OWNER}`)
})

test('delete uses hard DELETE scoped by advisor_user_id and cleans notifications', async () => {
  const pool = fakePool([{ id: LEAD, advisor_user_id: OWNER, status: 'new' }])
  const ok = await deleteAdvisorConsultationLeadForOwner(pool, OWNER, LEAD)
  assert.equal(ok.ok, true)
  const leadDelete = pool.calls.find((c) => c.text.includes('DELETE FROM advisor_consultation_leads'))
  assert.ok(leadDelete)
  assert.match(leadDelete.text, /advisor_user_id/)
  assert.deepEqual(leadDelete.values, [LEAD, OWNER])

  const notificationDelete = pool.calls.find((c) => c.text.includes('DELETE FROM notifications'))
  assert.ok(notificationDelete)
  assert.match(notificationDelete.text, /user_id/)
  assert.match(notificationDelete.text, /reference_id/)
  assert.deepEqual(notificationDelete.values, [OWNER, 'advisor_consultation_lead', LEAD.toLowerCase()])

  const pushDelete = pool.calls.find((c) => c.text.includes('DELETE FROM notification_push_outbox'))
  assert.ok(pushDelete)
  assert.match(pushDelete.text, /recipient_user_id/)
  assert.match(pushDelete.text, /dedupe_key/)
  assert.deepEqual(pushDelete.values[0], OWNER)
  assert.match(String(pushDelete.values[2]), new RegExp(LEAD))

  const miss = await deleteAdvisorConsultationLeadForOwner(pool, OTHER_USER, LEAD)
  assert.deepEqual(miss, { ok: false, code: 'not_found' })
})

test('list query applies status filter before LIMIT', async () => {
  const pool = fakePool([])
  await listAdvisorConsultationLeadsForOwner(pool, OWNER, 'checked')
  assert.match(pool.calls[0].text, /LOWER\(TRIM\(status\)\) IN \('checked', 'completed'\)/)
  assert.match(pool.calls[0].text, /LIMIT 200/)

  await listAdvisorConsultationLeadsForOwner(pool, OWNER, 'new')
  assert.match(pool.calls[1].text, /NOT \(LOWER\(TRIM\(status\)\) IN \('checked', 'completed'\)\)/)
})

test('count buckets treat unknown status as new', async () => {
  const pool = fakePool([
    { id: LEAD, advisor_user_id: OWNER, status: 'new' },
    { id: 'other', advisor_user_id: OWNER, status: 'garbage' },
  ])
  pool.query = async (text, values) => {
    pool.calls.push({ text, values })
    if (text.includes('COUNT(*)')) {
      return {
        rowCount: 1,
        rows: [{
          total: 2,
          new_count: 2,
          checked_count: 0,
        }],
      }
    }
    return { rowCount: 0, rows: [] }
  }
  const counts = await countAdvisorConsultationLeadBuckets(pool, OWNER)
  assert.match(pool.calls[0].text, /NOT \(LOWER\(TRIM\(status\)\)/)
  assert.equal(counts.new, 2)
})

test('routes: auth, malformed id, invalid status/filter, delete owner/cross-user', async () => {
  const pool = fakePool([{ id: LEAD, advisor_user_id: OWNER, status: 'new' }])
  const { call } = harness(pool)

  const unauth = await call('GET /me/advisor-consultation-leads', { user: null })
  assert.equal(unauth.status, 401)

  const badFilter = await call('GET /me/advisor-consultation-leads', { query: { status: 'done' } })
  assert.equal(badFilter.status, 400)

  for (const key of ['GET /me/advisor-consultation-leads/:id', 'PATCH /me/advisor-consultation-leads/:id', 'DELETE /me/advisor-consultation-leads/:id']) {
    const r = await call(key, { id: 'not-a-uuid', body: { status: 'checked' } })
    assert.equal(r.status, 400)
  }

  const bad = await call('PATCH /me/advisor-consultation-leads/:id', { id: LEAD, body: { status: 'garbage' } })
  assert.equal(bad.status, 400)

  const legacyPatch = await call('PATCH /me/advisor-consultation-leads/:id', { id: LEAD, body: { status: 'completed' } })
  assert.equal(legacyPatch.status, 200)
  assert.equal(legacyPatch.body.item.status, 'checked')

  const okDelete = await call('DELETE /me/advisor-consultation-leads/:id', { id: LEAD })
  assert.equal(okDelete.status, 200)
  assert.equal(okDelete.body.ok, true)

  const crossPool = fakePool([{ id: LEAD, advisor_user_id: OWNER, status: 'new' }])
  const cross = harness(crossPool, { userId: OTHER_USER })
  assert.equal((await cross.call('DELETE /me/advisor-consultation-leads/:id', { id: LEAD })).status, 404)
  assert.equal((await cross.call('PATCH /me/advisor-consultation-leads/:id', { id: LEAD, body: { status: 'checked' } })).status, 404)
  const ownerAfterCross = harness(crossPool, { userId: OWNER })
  const untouched = await ownerAfterCross.call('GET /me/advisor-consultation-leads/:id', { id: LEAD })
  assert.equal(untouched.body.item.status, 'new')

  const missing = harness(fakePool([]))
  assert.equal((await missing.call('GET /me/advisor-consultation-leads/:id', { id: LEAD })).status, 404)
  assert.equal((await missing.call('PATCH /me/advisor-consultation-leads/:id', { id: LEAD, body: { status: 'checked' } })).status, 404)
  assert.equal((await missing.call('DELETE /me/advisor-consultation-leads/:id', { id: LEAD })).status, 404)
})

test('routes: DB error uses handleDbError(e, req, res)', async () => {
  const failing = { async query() { throw Object.assign(new Error('db down'), { code: '57P01' }) } }
  const broken = harness(failing)
  for (const key of [
    'GET /me/advisor-consultation-leads',
    'GET /me/advisor-consultation-leads/:id',
    'PATCH /me/advisor-consultation-leads/:id',
    'DELETE /me/advisor-consultation-leads/:id',
  ]) {
    const r = await broken.call(key, { id: LEAD, body: { status: 'checked' } })
    assert.equal(r.status, 500)
    assert.equal(r.ended, true, `${key} always responds`)
  }
  assert.equal(broken.dbErrors.length, 4)
})