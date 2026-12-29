import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import { registerInsuranceClaimCaseS2Routes } from './registerInsuranceClaimCaseS2Routes.js'

describe('GET .../signatures/image', () => {
  let server
  let base

  before(async () => {
    const app = express()
    const router = express.Router()
    const claimRequestMw = [
      (req, _res, next) => {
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

  it('returns 404 when case is not accessible', async () => {
    const res = await fetch(`${base}/insurance-claim/cases/9/requests/2/signatures/image?role=insured`)
    assert.equal(res.status, 404)
  })
})