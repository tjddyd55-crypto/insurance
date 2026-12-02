import test from 'node:test'
import assert from 'node:assert/strict'
import { runDueAiRecurringRulesOnce } from './smsAiRecurringScheduler.js'

test('scheduler skips when SMS_AI_RECURRING_ENABLED is off', async () => {
  const prev = process.env.SMS_AI_RECURRING_ENABLED
  delete process.env.SMS_AI_RECURRING_ENABLED
  const result = await runDueAiRecurringRulesOnce({ query: async () => ({ rows: [] }) })
  assert.equal(result.enabled, false)
  if (prev) {
    process.env.SMS_AI_RECURRING_ENABLED = prev
  }
})