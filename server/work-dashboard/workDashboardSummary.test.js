import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import { registerWorkDashboardApi } from './registerWorkDashboardApi.js'
import { workDashboardSectionsForRole } from './workDashboardScope.js'
import { buildClaimRequestScopeWhere } from '../insurance-claim/claimRequestAccessScope.js'

function fakeRequireAuth(req, res, next) {
  const id = String(req.headers['x-test-user-id'] ?? '').trim()
  const gaRaw = req.headers['x-test-ga']
  if (!id) {
    return res.status(401).json({ message: '로그인이 필요합니다.' })
  }
  req.user = {
    id,
    gaId: gaRaw,
    role: req.headers['x-test-role'] ?? 'USER',
    name: 'QA',
    customerAccess: 'own',
  }
  next()
}

function silentPool() {
  return {
    async query() {
      return { rows: [{ c: 0 }] }
    },
  }
}

describe('workDashboardSectionsForRole', () => {
  it('USER gets full sections', () => {
    assert.equal(workDashboardSectionsForRole('USER').statusCards, true)
  })
  it('GA_STAFF limits sections', () => {
    assert.equal(workDashboardSectionsForRole('GA_STAFF').statusCards, false)
    assert.equal(workDashboardSectionsForRole('GA_STAFF').schedulePanels, true)
  })
})

describe('claim scope isolation', () => {
  it('buildClaimRequestScopeWhere ties orphan drafts to created_by user', () => {
    const req = { user: { id: 'user-a', gaId: 10, customerAccess: 'own' } }
    const { clause, params } = buildClaimRequestScopeWhere(req)
    assert.match(clause, /created_by/)
    assert.deepEqual(params, [10, 'user-a'])
    const reqB = { user: { id: 'user-b', gaId: 10, customerAccess: 'own' } }
    const other = buildClaimRequestScopeWhere(reqB)
    assert.notEqual(other.params[1], params[1])
  })
})

describe('GET /api/work-dashboard/summary auth', () => {
  let server
  let base
  before(async () => {
    const app = express()
    app.use(express.json())
    const router = express.Router()
    registerWorkDashboardApi(router, {
      pool: silentPool(),
      requireAuth: fakeRequireAuth,
      handleDbError: (e, _q, res) => res.status(500).json({ message: String(e?.message) }),
    })
    app.use('/api', router)
    server = await new Promise((resolve) => {
      const l = app.listen(0, () => resolve(l))
    })
    base = `http://127.0.0.1:${server.address().port}`
  })
  after(() => server.close())

  it('returns 401 without user header', async () => {
    const res = await fetch(`${base}/api/work-dashboard/summary`)
    assert.equal(res.status, 401)
  })

  it('returns summary for authed USER', async () => {
    const res = await fetch(`${base}/api/work-dashboard/summary`, {
      headers: { 'x-test-user-id': 'user-a', 'x-test-ga': '10', 'x-test-role': 'USER' },
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.success, true)
    assert.equal(body.data.role, 'USER')
    assert.equal(body.data.sections.todosToday?.status, 'ok')
  })
})