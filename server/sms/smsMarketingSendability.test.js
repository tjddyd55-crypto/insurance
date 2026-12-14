import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MARKETING_SKIP,
  evaluateMarketingSmsRecipientSkip,
  resolveMarketingSmsSkipAtSend,
} from './smsMarketingSendability.js'

test('evaluateMarketingSmsRecipientSkip — customer card opt-out wins over sendable phone', () => {
  const r = evaluateMarketingSmsRecipientSkip({
    phone: '01012345678',
    customer: { sms_opt_out: true },
    optOutPhoneSet: new Set(),
  })
  assert.equal(r.sendable, false)
  assert.equal(r.skipReason, MARKETING_SKIP.CUSTOMER_SMS_OPT_OUT)
})

test('evaluateMarketingSmsRecipientSkip — phone list opt-out without customer record', () => {
  const r = evaluateMarketingSmsRecipientSkip({
    phone: '01099998888',
    customer: null,
    optOutPhoneSet: new Set(['01099998888']),
  })
  assert.equal(r.sendable, false)
  assert.equal(r.skipReason, MARKETING_SKIP.OPT_OUT)
})

test('resolveMarketingSmsSkipAtSend loads fresh customer opt-out', async () => {
  const executor = {
    query: async () => ({
      rowCount: 1,
      rows: [{ id: 42, sms_opt_out: true }],
    }),
  }
  const r = await resolveMarketingSmsSkipAtSend(
    executor,
    { tenantId: 1, userId: 'u1' },
    {
      phone: '01011112222',
      customerId: 42,
      optOutPhoneSet: new Set(),
    },
  )
  assert.equal(r.skipReason, MARKETING_SKIP.CUSTOMER_SMS_OPT_OUT)
})