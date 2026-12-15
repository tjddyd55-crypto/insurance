import assert from 'node:assert/strict'
import test from 'node:test'

import { executeTossBillingCharge } from './providers/tossBillingService.js'
import { validateTossPaymentAgainstExpected } from './providers/toss/tossPaymentValidation.js'
import { finalizeInsurancePaymentAsPaid } from './subscriptionLifecycle.js'

function makePaymentRow(overrides = {}) {
  return {
    id: 42,
    user_id: 'user-1',
    tenant_id: 1,
    provider: 'toss',
    status: 'pending',
    order_id: 'onefc_ib_42_abcd',
    total_amount: 9900,
    billing_cycle: 'monthly',
    plan_code: 'insurance_basic',
    promotion_code: null,
    provider_payment_key: null,
    ...overrides,
  }
}

function makeMockClient(paymentRow) {
  const subscription = { periodEnd: null }
  const queries = []
  return {
    queries,
    subscription,
    async query(sql, params) {
      queries.push({ sql: String(sql), params })
      const text = String(sql)
      if (text.includes('FROM billing_payments') && text.includes('FOR UPDATE')) {
        return { rows: [paymentRow], rowCount: 1 }
      }
      if (text.includes('UPDATE billing_payments') && text.includes("status = 'paid'")) {
        paymentRow.status = 'paid'
        return { rowCount: 1 }
      }
      if (text.includes('UPDATE billing_payments') && text.includes('provider_payment_key')) {
        paymentRow.provider_payment_key = params?.[1] ?? null
        return { rowCount: 1 }
      }
      if (text.includes('UPDATE billing_subscriptions')) {
        subscription.periodEnd = params[4]
        return { rowCount: 1 }
      }
      if (text.includes('INSERT INTO billing_events') || text.includes('UPDATE billing_referrals')) {
        return { rows: [], rowCount: 0 }
      }
      if (text.includes('FROM billing_plans') && text.includes('base_usage_months')) {
        return {
          rows: [{
            code: paymentRow.plan_code,
            amount: paymentRow.total_amount,
            monthly_total: paymentRow.total_amount,
            cycle: paymentRow.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
            base_usage_months: 1,
            bonus_usage_months: 0,
          }],
          rowCount: 1,
        }
      }
      if (text.includes('FROM billing_plans WHERE code')) {
        return {
          rows: [{
            amount: paymentRow.total_amount,
            monthly_total: paymentRow.total_amount,
            yearly_total: paymentRow.total_amount,
            apply_vat: true,
            vat_rate: 0.1,
          }],
          rowCount: 1,
        }
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }
}

test('Toss approval stores the provider key and advances the subscription once', async (t) => {
  const payment = makePaymentRow()
  const client = makeMockClient(payment)
  const fetch = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(new URL(url).pathname, '/v1/billing/test-billing-key')
    assert.equal(request.method, 'POST')
    const body = JSON.parse(request.body)
    assert.equal(body.orderId, payment.order_id)
    assert.equal(body.amount, payment.total_amount)
    return Response.json({
      status: 'DONE',
      orderId: payment.order_id,
      totalAmount: payment.total_amount,
      paymentKey: 'provider-pay-1',
    })
  })
  const result = await executeTossBillingCharge(client, {
    paymentId: payment.id, userId: payment.user_id, orderId: payment.order_id,
    totalAmount: payment.total_amount, billingKey: 'test-billing-key', customerKey: 'test-customer',
    secretKey: 'test_sk_fixture', periodAnchor: '2026-12-11T00:00:00Z',
  })
  assert.equal(result.subscriptionStatus, 'active_paid')
  assert.equal(payment.status, 'paid')
  assert.equal(payment.provider_payment_key, 'provider-pay-1')
  assert.ok(client.subscription.periodEnd)
  const savedPeriod = client.subscription.periodEnd
  await assert.rejects(() => finalizeInsurancePaymentAsPaid(client, {
    paymentId: payment.id, source: 'toss', periodAnchor: '2027-01-11T00:00:00Z',
  }), { message: 'payment_not_pending' })
  assert.equal(client.subscription.periodEnd, savedPeriod)
  assert.equal(client.queries.filter(({ sql }) => sql.includes('UPDATE billing_subscriptions')).length, 1)
  assert.equal(fetch.mock.callCount(), 1)
})

test('standalone Toss payment validator rejects an amount mismatch', () => {
  const result = validateTossPaymentAgainstExpected({
    status: 'DONE', orderId: 'test-order', totalAmount: 100, paymentKey: 'test-payment',
  }, { orderId: 'test-order', totalAmount: 9900 })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'amount_mismatch')
})

test('repeated concurrent attempts against an already-paid row perform only reads', async () => {
  const payment = makePaymentRow({ status: 'paid' })
  const client = makeMockClient(payment)
  const attempts = await Promise.allSettled([
    finalizeInsurancePaymentAsPaid(client, { paymentId: payment.id, source: 'toss' }),
    finalizeInsurancePaymentAsPaid(client, { paymentId: payment.id, source: 'toss' }),
  ])
  assert.deepEqual(attempts.map((attempt) => [attempt.status, attempt.reason?.message]), [
    ['rejected', 'payment_not_pending'],
    ['rejected', 'payment_not_pending'],
  ])
  assert.equal(client.queries.length, 2)
  assert.ok(client.queries.every(({ sql }) => /^\s*SELECT\b/i.test(sql)))
})
