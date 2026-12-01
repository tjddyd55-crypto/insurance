import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clearAiSmsGroupCachesForTests,
  createAiSmsGroupPreviewToken,
  rememberAiSmsGroupIdempotency,
  resolveAiSmsGroupIdempotency,
  verifyAiSmsGroupPreviewToken,
} from './aiSmsGroupPreviewToken.js'

const ENV = { SMS_AI_GROUP_PREVIEW_SECRET: 'test-secret' }

test('preview token allows subset after exclusion but rejects injected id', () => {
  const scope = { userId: 'u1', tenantId: 9 }
  const ids = [1, 2, 3]
  const { token } = createAiSmsGroupPreviewToken({ ...scope, customerIds: ids }, ENV)
  const subset = verifyAiSmsGroupPreviewToken(token, { ...scope, customerIds: [1, 3] }, ENV)
  assert.equal(subset.ok, true)
  const injected = verifyAiSmsGroupPreviewToken(token, { ...scope, customerIds: [1, 99] }, ENV)
  assert.equal(injected.ok, false)
  assert.equal(injected.code, 'PREVIEW_INJECTED_ID')
})

test('idempotency returns same group id', () => {
  clearAiSmsGroupCachesForTests()
  const scope = { userId: 'u1', tenantId: 9 }
  rememberAiSmsGroupIdempotency(scope, 'key-1', 55)
  assert.equal(resolveAiSmsGroupIdempotency(scope, 'key-1'), 55)
  assert.equal(resolveAiSmsGroupIdempotency(scope, 'key-2'), null)
})