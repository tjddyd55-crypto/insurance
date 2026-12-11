import assert from 'node:assert/strict'
import test from 'node:test'

import { registerInsuranceBillingApi } from '../registerInsuranceBillingApi.js'

test('payment request maps a disabled Toss setup and rolls back without sending a charge', async (t) => {
  const previousProvider = process.env.INSURANCE_BILLING_PROVIDER
  process.env.INSURANCE_BILLING_PROVIDER = 'toss'
  t.after(() => {
    if (previousProvider == null) delete process.env.INSURANCE_BILLING_PROVIDER
    else process.env.INSURANCE_BILLING_PROVIDER = previousProvider
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected provider call'))
  const routes = new Map()
  const transactions = []
  const client = {
    async query(sql) {
      if (/FROM payment_settings/.test(sql)) {
        return { rows: [{ provider: 'toss', mode: 'virtual', is_enabled: false }] }
      }
      if (/INSERT INTO payment_settings/.test(sql)) return { rows: [] }
      transactions.push(sql)
      return { rows: [] }
    },
    release() { transactions.push('released') },
  }
  registerInsuranceBillingApi({
    get() {},
    patch() {},
    delete() {},
    post(path, ...handlers) { routes.set(path, handlers.at(-1)) },
  }, {
    pool: { connect: async () => client },
    handleDbError: (err) => assert.fail(err.message),
  })

  let status
  await routes.get('/billing/payments/request')({ user: { id: 'test-user' }, body: {} }, {
    status(code) { status = code; return this },
    json(body) { assert.equal(body.message, 'Toss 결제가 아직 활성화되지 않았습니다.') },
  })
  assert.equal(status, 400)
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(transactions, ['BEGIN', 'ROLLBACK', 'released'])
})
