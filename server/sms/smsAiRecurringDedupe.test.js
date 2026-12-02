import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTriggerInstanceKey } from './smsAutomationDedupe.js'

test('AI_RECURRING trigger key encodes rule and scheduled at', () => {
  const key = buildTriggerInstanceKey('AI_RECURRING', {
    ruleId: 42,
    scheduledAt: '2026-06-02T10:00:00+09:00',
  })
  assert.equal(key, 'AI_RECURRING:42:2026-06-02T10:00:00+09:00')
})