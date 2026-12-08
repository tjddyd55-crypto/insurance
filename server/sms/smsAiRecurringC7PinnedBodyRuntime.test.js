import test from 'node:test'
import assert from 'node:assert/strict'
import { mapAiRecurringRuleRowToApi } from './smsAiRecurringConfig.js'
import { runAiRecurringRuleOccurrence } from './smsAiRecurringExecutionService.js'

const PINNED_TEXT = '안녕하세요 {고객명} 건강 챙기세요.'

const BASE_CONFIG = {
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
  startDate: '2020-01-01',
  occurrenceIndex: 0,
  nextOccurrenceBody: {
    body: PINNED_TEXT,
    pinnedAt: '2026-12-08T01:00:00.000Z',
  },
}

test('mapAiRecurringRuleRowToApi never exposes nextOccurrenceBody in aiRecurring', () => {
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
    ai_recurring_config: BASE_CONFIG,
  })
  assert.ok(api.pinnedNextOccurrence)
  assert.equal(api.aiRecurring.nextOccurrenceBody, undefined)
  assert.equal('nextOccurrenceBody' in api.aiRecurring, false)
})

test('runAiRecurringRuleOccurrence uses pinned body without AI and clears pin', async () => {
  let generateCalled = false
  /** @type {{ messageBody?: string; occurrenceMeta?: object } | null} */
  let lastOccurrencePatch = null
  const state = {
    rule: {
      id: 42,
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      rule_name: 'pin-test',
      is_active: true,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      next_scheduled_at: null,
      last_run_at: null,
      last_run_status: null,
      ai_recurring_config: { ...BASE_CONFIG },
    },
  }

  const executor = {
    query: async (text, params) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules') && sql.includes('deleted_at IS NULL')) {
        return { rowCount: 1, rows: [state.rule] }
      }
      if (sql.includes('FROM customers') || sql.includes('search')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 1,
              name: '홍길동',
              phone: '01012345678',
              gender: 'male',
              insurance_age: 40,
              birth_date: null,
              ssn: null,
              next_age_date: null,
              created_at: new Date(),
            },
          ],
        }
      }
      if (sql.includes('sms_opt_out')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('FROM sms_ai_recurring_occurrences') && sql.includes('trigger_instance_key')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('INSERT INTO sms_ai_recurring_occurrences')) {
        return { rowCount: 1, rows: [{ id: 9001 }] }
      }
      if (sql.includes('scheduler_locks')) {
        return { rowCount: 1, rows: [{ id: 1 }] }
      }
      if (sql.includes('UPDATE sms_ai_recurring_occurrences')) {
        lastOccurrencePatch = {
          messageBody: params?.[1] ?? undefined,
          aiStatus: params?.[2] ?? undefined,
          occurrenceMeta:
            params?.[11] != null ? JSON.parse(String(params[11])) : undefined,
        }
        return { rowCount: 1, rows: [] }
      }
      if (sql.includes('ai_recurring_config = $1::jsonb')) {
        state.rule.ai_recurring_config = JSON.parse(String(params[0]))
        return { rowCount: 1, rows: [] }
      }
      if (sql.includes('SELECT ai_recurring_config')) {
        return {
          rowCount: 1,
          rows: [{ ai_recurring_config: state.rule.ai_recurring_config }],
        }
      }
      if (sql.includes('UPDATE sms_automation_rules') && sql.includes('last_run')) {
        return { rowCount: 1, rows: [] }
      }
      if (sql.includes('message_body') && sql.includes('ORDER BY')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('sms_ai_reference_materials')) {
        return { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  const result = await runAiRecurringRuleOccurrence(
    executor,
    { tenantId: 1, userId: 'u1', gaId: null },
    42,
    {
      runType: 'MANUAL',
      scheduledAt: '2026-06-02T10:00:00+09:00',
      generationDeps: {
        generateText: async () => {
          generateCalled = true
          throw new Error('generateText must not run when pinned body is set')
        },
      },
    },
  )

  assert.equal(generateCalled, false)
  assert.equal(result.pendingApproval, true)
  assert.ok(lastOccurrencePatch)
  assert.equal(lastOccurrencePatch.aiStatus, 'GENERATED')
  assert.equal(lastOccurrencePatch.messageBody, PINNED_TEXT)
  assert.equal(lastOccurrencePatch.occurrenceMeta?.usedPinnedBody, true)
  assert.equal(state.rule.ai_recurring_config.nextOccurrenceBody, undefined)
})