import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mockAllowed, number, MockFaxProvider, scenarios } from './provider.js'
import { current } from './service.js'
import { buildClaimRequestGeneratedDocumentStorageKey } from '../insurance-claim/storage/claimDocumentStorage.js'
test('safe defaults and isolated mock environments', () => {
  for (const env of [
    {},
    { NODE_ENV: 'production' },
    {
      RAILWAY_ENVIRONMENT_NAME: 'production',
      FAX_FEATURE_ENABLED: 'true',
      NODE_ENV: 'development',
    },
    { NODE_ENV: 'development', FAX_REAL_SEND_ENABLED: 'true' },
    { NODE_ENV: 'test', FAX_PROVIDER: 'unknown' },
  ])
    assert.equal(mockAllowed(env), false)
  assert(mockAllowed({ RAILWAY_ENVIRONMENT_NAME: 'development' }))
})
test('Korean fax formats and virtual numbers', () => {
  assert.equal(number('+82 (0)2-123-4567'), '021234567')
  assert.equal(number('+82 505 1111 2222'), '050511112222')
  for (const invalid of [
    '',
    '01012345678',
    '123abc',
    '+10123456789',
    '02--123',
  ])
    assert.equal(number(invalid), null)
})
test('mock lifecycle and invalid webhook rejection', async () => {
  const p = new MockFaxProvider()
  const body = Buffer.from('test')
  const mac = createHmac('sha256', 'test').update(body).digest('hex')
  assert(p.verifyWebhook(body, mac, 'test'))
  assert(!p.verifyWebhook(body, mac, 'other'))
  assert.equal(p.normalizeStatus('NEW'), 'UNKNOWN')
  assert.equal(
    (await p.sendFax({ id: 42, recipient: '0212345678', bytes: body })).status,
    'ACCEPTED',
  )
  const expected = [
    'SUCCESS',
    'FAILED',
    'FAILED',
    'FAILED',
    'SENDING',
    'FAILED',
    'PARTIAL_SUCCESS',
    'UNKNOWN',
    'FAILED',
    'CANCELED',
    'UNKNOWN',
    'FAILED',
  ]
  for (const [i, scenario] of scenarios.entries())
    assert.equal(
      (await p.getFaxStatus({ scenario, pages: 3, created_at: new Date() }))
        .status,
      expected[i],
    )
})
test('only current full documents are eligible and regeneration changes revision', () => {
  const storageKey = buildClaimRequestGeneratedDocumentStorageKey({
    userId: 'test',
    claimRequestId: 1,
    documentType: 'full',
    generation: 1,
  })
  const meta = {
    generation: 1,
    documents: [{ kind: 'full', storageKey, pageCount: 2 }],
  }
  const r = {
    id: 1,
    generated: true,
    pdfStale: false,
    generatedDocumentMetadata: meta,
  }
  const row = { createdBy: 'test', requests: [r] }
  const rev = current(row)[0].revision
  meta.generation++
  assert.notEqual(current(row)[0].revision, rev)
  r.pdfStale = true
  assert.equal(current(row).length, 0)
  r.pdfStale = false
  meta.documents[0].kind = 'bundle'
  assert.equal(current(row).length, 0)
})

import { previewPolicy, validGrants } from './policy.js'
test('pricing simulation keeps grants separate and never debits credit', () => {
  const grants = [{ actor: 'A', free: 2, prepaid: 35, limit: 0 }]
  assert(validGrants(grants))
  assert(!validGrants([...grants, ...grants]))
  const cfg = { plan: 'prepaid', freePages: 3, grants, price: 15 }
  assert.deepEqual(previewPolicy(cfg, 'A', 8), {
    free: 5,
    estimated: '45',
    shortfall: '10',
  })
  assert.equal(previewPolicy(cfg, 'B', 8).estimated, '75')
  assert.equal(previewPolicy({ ...cfg, plan: 'free' }, 'A', 8).estimated, '0')
  assert.equal(grants[0].prepaid, 35)
})
