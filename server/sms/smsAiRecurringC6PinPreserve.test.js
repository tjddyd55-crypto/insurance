import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mapAiRecurringRuleRowToApi,
  mergeAiRecurringConfigPreservingPin,
  normalizeAiRecurringConfig,
  stripClientSuppliedNextOccurrenceBody,
} from './smsAiRecurringConfig.js'
import { createAiRecurringRule, updateAiRecurringRule } from './smsAiRecurringRuleService.js'

const BASE_RECURRING = {
  keywords: ['건강'],
  keywordMode: 'rotate',
  style: 'friendly',
  length: 'normal',
  scheduleType: 'daily',
  sendTime: '10:00',
  sendMode: 'confirm',
  generationMode: 'keyword',
  targetType: 'all_sendable',
  senderNumberId: 9,
  startDate: '2026-01-01',
  occurrenceIndex: 0,
}

const PIN = {
  nextOccurrenceBody: {
    body: '고정된 다음 회차 본문 {고객명}',
    pinnedAt: '2026-12-08T01:00:00.000Z',
  },
}

test('client-supplied nextOccurrenceBody is stripped on normalize', () => {
  const cfg = normalizeAiRecurringConfig({
    ...BASE_RECURRING,
    nextOccurrenceBody: { body: 'inject', pinnedAt: 'x' },
  })
  assert.equal(cfg.nextOccurrenceBody, undefined)
})

test('merge preserves pin when content fingerprint unchanged', () => {
  const prev = { ...BASE_RECURRING, ...PIN }
  const normalized = normalizeAiRecurringConfig({ ...BASE_RECURRING, sendMode: 'auto' })
  const merged = mergeAiRecurringConfigPreservingPin(prev, normalized)
  assert.deepEqual(merged.nextOccurrenceBody, PIN.nextOccurrenceBody)
})

test('merge drops pin when keywords change', () => {
  const prev = { ...BASE_RECURRING, ...PIN }
  const normalized = normalizeAiRecurringConfig({ ...BASE_RECURRING, keywords: ['자동차'] })
  const merged = mergeAiRecurringConfigPreservingPin(prev, normalized)
  assert.equal(merged.nextOccurrenceBody, undefined)
})

test('mapAiRecurringRuleRowToApi exposes pinnedNextOccurrence and hides body in aiRecurring', () => {
  const api = mapAiRecurringRuleRowToApi({
    id: 1,
    rule_name: 'r',
    trigger_type: 'AI_RECURRING',
    is_active: true,
    send_time: '10:00',
    message_body: '{고객명}',
    created_at: new Date(),
    updated_at: new Date(),
    next_scheduled_at: null,
    last_run_at: null,
    last_run_status: null,
    ai_recurring_config: { ...BASE_RECURRING, ...PIN },
  })
  assert.ok(api.pinnedNextOccurrence)
  assert.equal(api.pinnedNextOccurrence.bodyPreview, PIN.nextOccurrenceBody.body)
  assert.equal(api.aiRecurring.nextOccurrenceBody, undefined)
})

function makeRecurringRuleExecutor(state) {
  return {
    query: async (text, params) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules') && sql.includes('deleted_at IS NULL')) {
        return { rowCount: 1, rows: [state.rule] }
      }
      if (sql.includes('UPDATE sms_automation_rules')) {
        const nextConfig = JSON.parse(params[3])
        state.rule = {
          ...state.rule,
          rule_name: params[0],
          send_time: params[1],
          is_active: params[2],
          ai_recurring_config: nextConfig,
          updated_at: new Date(),
        }
        state.lastSavedConfig = nextConfig
        return { rowCount: 1, rows: [state.rule] }
      }
      return { rowCount: 0, rows: [] }
    },
  }
}

test('updateAiRecurringRule — pin survives isActive-only PATCH', async () => {
  const state = {
    rule: {
      id: 42,
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      rule_name: '테스트',
      is_active: false,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      ai_recurring_config: { ...BASE_RECURRING, ...PIN },
    },
    lastSavedConfig: null,
  }
  const executor = makeRecurringRuleExecutor(state)
  await updateAiRecurringRule(executor, { tenantId: 1, userId: 'u1' }, 42, { isActive: true })
  assert.deepEqual(state.lastSavedConfig.nextOccurrenceBody, PIN.nextOccurrenceBody)
})

test('updateAiRecurringRule — pin survives unchanged-content save', async () => {
  const state = {
    rule: {
      id: 43,
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      rule_name: '테스트',
      is_active: true,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      ai_recurring_config: { ...BASE_RECURRING, ...PIN },
    },
    lastSavedConfig: null,
  }
  const executor = makeRecurringRuleExecutor(state)
  await updateAiRecurringRule(executor, { tenantId: 1, userId: 'u1' }, 43, {
    ruleName: '테스트',
    aiRecurring: { ...BASE_RECURRING },
  })
  assert.deepEqual(state.lastSavedConfig.nextOccurrenceBody, PIN.nextOccurrenceBody)
})

test('updateAiRecurringRule — pin dropped when keywords change', async () => {
  const state = {
    rule: {
      id: 44,
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      rule_name: '테스트',
      is_active: true,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      ai_recurring_config: { ...BASE_RECURRING, ...PIN },
    },
    lastSavedConfig: null,
  }
  const executor = makeRecurringRuleExecutor(state)
  await updateAiRecurringRule(executor, { tenantId: 1, userId: 'u1' }, 44, {
    aiRecurring: { ...BASE_RECURRING, keywords: ['보험'] },
  })
  assert.equal(state.lastSavedConfig.nextOccurrenceBody, undefined)
})

test('createAiRecurringRule ignores client nextOccurrenceBody', async () => {
  let savedConfig = null
  const executor = {
    query: async (text, params) => {
      const sql = String(text)
      if (sql.includes('INSERT INTO sms_automation_rules')) {
        savedConfig = JSON.parse(params[7])
        return {
          rowCount: 1,
          rows: [
            {
              id: 100,
              rule_name: params[3],
              trigger_type: 'AI_RECURRING',
              is_active: true,
              send_time: params[4],
              message_body: params[5],
              created_at: new Date(),
              updated_at: new Date(),
              next_scheduled_at: params[8],
              last_run_at: null,
              last_run_status: null,
              ai_recurring_config: savedConfig,
            },
          ],
        }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  await createAiRecurringRule(
    executor,
    { tenantId: 1, userId: 'u1' },
    {
      ruleName: 'new',
      aiRecurring: {
        ...BASE_RECURRING,
        nextOccurrenceBody: { body: 'evil', pinnedAt: 'x' },
      },
    },
  )
  assert.equal(savedConfig.nextOccurrenceBody, undefined)
})

test('stripClientSuppliedNextOccurrenceBody is no-op for non-objects', () => {
  assert.equal(stripClientSuppliedNextOccurrenceBody(null), null)
})
test('legacy recurring rules stay contracted and explicit scope changes invalidate content pins', () => {
  assert.equal(normalizeAiRecurringConfig(BASE_RECURRING).contractStatus, 'CONTRACTED')
  for (const contractStatus of ['UNCONTRACTED', 'ALL']) {
    const next = normalizeAiRecurringConfig({ ...BASE_RECURRING, contractStatus })
    assert.equal(next.contractStatus, contractStatus)
    assert.equal(mergeAiRecurringConfigPreservingPin({ ...BASE_RECURRING, ...PIN }, next).nextOccurrenceBody, undefined)
  }
  assert.throws(() => normalizeAiRecurringConfig({ ...BASE_RECURRING, contractStatus: 'unexpected' }), { status: 400 })
})
