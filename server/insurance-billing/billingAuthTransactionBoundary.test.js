import assert from 'node:assert/strict'
import test from 'node:test'

import { decryptPaymentSecret, encryptPaymentSecret } from '../billing/paymentSettingsCrypto.js'
import { confirmTossBillingAuth } from './providers/tossBillingService.js'

function fixture(t, response) {
  const previousKey = process.env.PAYMENT_SETTINGS_SECRET_KEY
  process.env.PAYMENT_SETTINGS_SECRET_KEY = '0'.repeat(64)
  t.after(() => {
    if (previousKey == null) delete process.env.PAYMENT_SETTINGS_SECRET_KEY
    else process.env.PAYMENT_SETTINGS_SECRET_KEY = previousKey
  })
  const credentials = new Map()
  const events = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(new URL(url).pathname, '/v1/billing/authorizations/issue')
    assert.deepEqual(JSON.parse(request.body), { authKey: 'test-auth', customerKey: 'test-customer' })
    return response()
  })
  const client = {
    async query(sql, params) {
      if (/INSERT INTO payment_settings/.test(sql)) return { rows: [] }
      if (/FROM payment_settings/.test(sql)) return {
        rows: [{
          provider: 'toss', mode: 'virtual', is_enabled: true,
          secret_key_ciphertext: encryptPaymentSecret('test_sk_fixture'),
        }],
      }
      if (/FROM billing_payment_credentials/.test(sql)) {
        assert.deepEqual(params, ['test-user'])
        return { rows: [{ provider_customer_key: 'test-customer' }] }
      }
      if (/INSERT INTO billing_payment_credentials/.test(sql)) {
        credentials.set(params[0], decryptPaymentSecret(params[2]))
        return { rows: [] }
      }
      if (/INSERT INTO billing_events/.test(sql)) {
        events.push(params)
        return { rows: [] }
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  return {
    fetch, credentials, events,
    confirm: (customerKey = 'test-customer', authKey = 'test-auth') =>
      confirmTossBillingAuth(client, { userId: 'test-user', customerKey, authKey }),
  }
}

test('auth confirmation saves the provider credential and replaces it on re-registration', async (t) => {
  let issueCount = 0
  const { confirm, credentials, events } = fixture(t, () => Response.json({
    billingKey: `test-billing-${++issueCount}`,
    card: { issuerCode: 'TEST', number: '1234-****-****-5678' },
  }))
  for (let attempt = 1; attempt <= 2; attempt++) {
    assert.deepEqual(await confirm(), {
      ok: true, hasBillingKey: true, cardCompany: 'TEST', cardNumberMasked: '1234-****-****-5678',
    })
    assert.deepEqual([...credentials], [['test-user', `test-billing-${attempt}`]])
  }
  assert.equal(events.length, 2)
})

test('auth confirmation rejects missing or mismatched identity before contacting Toss', async (t) => {
  const { confirm, fetch, credentials } = fixture(t, () => assert.fail('unexpected provider call'))
  await assert.rejects(() => confirm('test-customer', ''), /billing_auth_invalid/)
  await assert.rejects(() => confirm('wrong-customer'), /billing_customer_key_mismatch/)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(credentials.size, 0)
})

test('auth confirmation does not persist a credential after provider rejection', async (t) => {
  const { confirm, fetch, credentials, events } = fixture(t,
    () => Response.json({ code: 'INVALID_AUTH_KEY' }, { status: 400 }))
  await assert.rejects(confirm, /toss_/)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(credentials.size, 0)
  assert.equal(events.length, 0)
})
