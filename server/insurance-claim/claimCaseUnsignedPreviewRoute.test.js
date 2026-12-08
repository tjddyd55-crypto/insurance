import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import { registerInsuranceClaimCaseS2Routes } from './registerInsuranceClaimCaseS2Routes.js'

describe('GET /insurance-claim/cases/:caseId/requests/:requestId/preview/:kind', () => {
  it('route is registered behind claimRequestMw in S2 routes', () => {
    const src = readFileSync(new URL('./registerInsuranceClaimCaseS2Routes.js', import.meta.url), 'utf8')
    assert.ok(src.includes("'/insurance-claim/cases/:caseId/requests/:requestId/preview/:kind'"))
    const idx = src.indexOf('/insurance-claim/cases/:caseId/requests/:requestId/preview/:kind')
    assert.ok(idx > 0)
    const slice = src.slice(idx, idx + 400)
    assert.match(slice, /\.\.\.claimRequestMw/)
  })

  describe('HTTP handler (invalid kind)', () => {
    let server
    let base
    let authHits

    before(async () => {
      authHits = 0
      const app = express()
      const router = express.Router()
      const claimRequestMw = [
        (req, _res, next) => {
          authHits += 1
          req.insuranceClaimGaId = 1
          req.user = { id: 'test-user' }
          next()
        },
      ]
      registerInsuranceClaimCaseS2Routes(router, {
        pool: { query: async () => ({ rows: [] }) },
        claimRequestMw,
        resolveClaimActorUserId: () => 'test-user',
        resolveClaimStorageUserId: () => 'test-user',
        handleDbError: (error, _req, res) => res.status(500).json({ message: String(error?.message ?? error) }),
        jwtSecret: 'test-secret',
      })
      app.use(router)
      server = await new Promise((resolve) => {
        const listener = app.listen(0, () => resolve(listener))
      })
      const { port } = server.address()
      base = `http://127.0.0.1:${port}`
    })

    after(() => server.close())

    it('runs claimRequestMw and returns 400 for unsupported kind', async () => {
      const before = authHits
      const res = await fetch(`${base}/insurance-claim/cases/1/requests/2/preview/bundle`)
      assert.ok(authHits > before)
      assert.equal(res.status, 400)
      const body = await res.json()
      assert.match(String(body.message ?? ''), /claim|consent/)
    })
  })
})