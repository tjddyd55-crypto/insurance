import test from 'node:test'
import assert from 'node:assert/strict'
import { registerCustomerExtraApi } from './customerExtraApi.js'

test('customer car file routes are registered', () => {
  const paths = new Set()
  const apiRouter = {
    get(path, ...handlers) {
      paths.add(`GET ${path}`)
    },
    post(path, ...handlers) {
      paths.add(`POST ${path}`)
    },
    patch() {},
    put() {},
    delete() {},
  }
  registerCustomerExtraApi(apiRouter, {
    pool: { connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) },
    requireAuth: (_req, _res, next) => next?.(),
    handleDbError: () => {},
  })
  assert.ok(paths.has('GET /customers/:customerId/cars/:carId/files'))
  assert.ok(paths.has('POST /customers/:customerId/cars/:carId/files/presign'))
  assert.ok(paths.has('POST /customers/:customerId/cars/:carId/files'))
})
