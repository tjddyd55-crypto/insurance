import assert from 'node:assert/strict'
import test from 'node:test'

import { finalizeInsurancePaymentAsPaid } from './subscriptionLifecycle.js'

test('finalizeInsurancePaymentAsPaid rejects an already-paid row without rewriting payment or subscription', async () => {
  const paymentRow = {
    id: 42,
    user_id: 'user-1',
    status: 'paid',
    total_amount: 9900,
    billing_cycle: 'monthly',
    plan_code: 'basic',
    tenant_id: 'tenant-1',
    promotion_code: null,
  }

  const queries = []
  const client = {
    async query(sql, params) {
      queries.push({ sql: String(sql), params })
      if (String(sql).includes('FROM billing_payments') && String(sql).includes('FOR UPDATE')) {
        return { rows: [paymentRow], rowCount: 1 }
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(
      () => finalizeInsurancePaymentAsPaid(client, { paymentId: 42, source: 'toss' }),
      { message: 'payment_not_pending' },
    )
  }
  assert.equal(queries.length, 2)
  assert.ok(queries.every(({ sql, params }) => /^\s*SELECT\b/i.test(sql) && params[0] === 42))
})

test('finalizeInsurancePaymentAsPaid still rejects non-paid non-pending status', async () => {
  const client = {
    async query(sql) {
      if (String(sql).includes('FROM billing_payments')) {
        return {
          rows: [
            {
              id: 7,
              user_id: 'user-1',
              status: 'failed',
              total_amount: 9900,
              billing_cycle: 'monthly',
              plan_code: 'basic',
            },
          ],
          rowCount: 1,
        }
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }

  await assert.rejects(
    () => finalizeInsurancePaymentAsPaid(client, { paymentId: 7, source: 'toss' }),
    /payment_not_pending/,
  )
})
