import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { registerGaAdminManagementApi } from './registerGaAdminManagementApi.js'
import { StaffDeleteBlockedError } from './services/gaStaffHardDeleteService.js'

const apiSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'registerGaAdminManagementApi.js'), 'utf8')

function gaAdminAuth(req, res, next) {
  const role = String(req.headers['x-role'] ?? '')
  const gaId = req.headers['x-ga-id']
  if (!role) {
    return res.status(401).json({ message: 'unauthorized' })
  }
  req.user = {
    id: String(req.headers['x-user-id'] ?? 'ga-admin-1'),
    role,
    gaId: gaId != null ? Number(gaId) : undefined,
  }
  next()
}

describe('registerGaAdminManagementApi staff DELETE', () => {
  it('DELETE /ga-admin/delegates/:id 라우트가 등록되어 있다', () => {
    assert.match(apiSource, /apiRouter\.delete\('\/ga-admin\/delegates\/:id'/)
  })

  let server
  let base
  let deleteCalls

  before(async () => {
    deleteCalls = []
    const users = new Map([
      ['staff-ok', { id: 'staff-ok', role: 'GA_STAFF', ga_id: 10, is_deleted: false }],
      ['staff-other-ga', { id: 'staff-other-ga', role: 'GA_STAFF', ga_id: 99, is_deleted: false }],
      ['admin-self', { id: 'admin-self', role: 'GA_ADMIN', ga_id: 10, is_deleted: false }],
    ])

    const pool = {}

    async function systemQuery(_executor, sql, params) {
      const id = params?.[0]
      if (sql.includes('FROM users WHERE id = $1 AND is_deleted')) {
        const row = users.get(id)
        if (!row || row.is_deleted) {
          return { rowCount: 0, rows: [] }
        }
        return { rowCount: 1, rows: [row] }
      }
      if (sql.includes('FROM users WHERE id = $1') && !sql.includes('is_deleted')) {
        const row = users.get(id)
        if (!row) {
          return { rowCount: 0, rows: [] }
        }
        return { rowCount: 1, rows: [{ id: row.id }] }
      }
      throw new Error(`unexpected systemQuery: ${sql}`)
    }

    const app = express()
    app.use(express.json())
    const router = express.Router()
    registerGaAdminManagementApi(router, {
      pool,
      requireAuth: gaAdminAuth,
      handleDbError: (error, _req, res) => res.status(500).json({ message: String(error?.message) }),
      systemQuery,
      safeQuery: systemQuery,
      bcrypt: { hash: async () => '' },
      validateCredentials: () => null,
      isUsernameTakenGlobally: async () => false,
      parseEntityStatus: () => 'active',
      mapGaDelegateAdminRow: (row) => row,
      tryCreateGaDelegateFromRequest: async () => ({ ok: false, status: 400, message: 'skip' }),
      executeGaStaffHardDelete: async (_pool, payload) => {
        deleteCalls.push(payload)
        return { deletedUserId: payload.targetUserId, deletedUsername: 'x' }
      },
    })

    app.use('/api', router)
    server = await new Promise((resolve) => {
      const listener = app.listen(0, () => resolve(listener))
    })
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(() => server?.close())

  const del = (userHeaders, id) =>
    fetch(`${base}/api/ga-admin/delegates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: userHeaders,
    })

  it('GA_ADMIN이 동일 GA GA_STAFF 삭제 시 204', async () => {
    deleteCalls.length = 0
    const headers = { 'x-role': 'GA_ADMIN', 'x-ga-id': '10', 'x-user-id': 'ga-admin-1' }
    const res = await del(headers, 'staff-ok')
    assert.equal(res.status, 204)
    assert.equal(deleteCalls.length, 1)
    assert.equal(deleteCalls[0].targetUserId, 'staff-ok')
  })

  it('GA_STAFF 요청자는 403', async () => {
    const headers = { 'x-role': 'GA_STAFF', 'x-ga-id': '10' }
    const res = await del(headers, 'staff-ok')
    assert.equal(res.status, 403)
  })

  it('다른 GA 소속은 403', async () => {
    const headers = { 'x-role': 'GA_ADMIN', 'x-ga-id': '10' }
    const res = await del(headers, 'staff-other-ga')
    const body = await res.json()
    assert.equal(res.status, 403)
    assert.match(body.message, /다른 GA/)
  })

  it('자기 자신 삭제 403', async () => {
    const headers = { 'x-role': 'GA_ADMIN', 'x-ga-id': '10', 'x-user-id': 'admin-self' }
    const res = await del(headers, 'admin-self')
    assert.equal(res.status, 403)
  })

  it('없는 id는 404', async () => {
    const headers = { 'x-role': 'GA_ADMIN', 'x-ga-id': '10' }
    const res = await del(headers, 'missing-id')
    assert.equal(res.status, 404)
  })

  it('StaffDeleteBlockedError 코드 형태', () => {
    const err = new StaffDeleteBlockedError([
      { table: 'customers', column: 'user_id', count: 1, classification: '업무·연관 데이터' },
    ])
    assert.equal(err.code, 'STAFF_DELETE_BLOCKED_DEPENDENCIES')
    assert.ok(err.blockers.length === 1)
  })
})