import test from 'node:test'
import assert from 'node:assert/strict'
import { runAiRecurringRuleOccurrence } from './smsAiRecurringExecutionService.js'
import { isCatchUpAllowedForConfigEdit } from './smsAiRecurringScheduler.js'

test('existing-body retry — auto sendMode + PENDING_APPROVAL must not enter send phase', async () => {
  let runInsertCount = 0
  const state = {
    rule: {
      id: 1,
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      rule_name: 'auto-review',
      is_active: true,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      next_scheduled_at: null,
      last_run_at: null,
      last_run_status: null,
      ai_recurring_config: {
        keywords: ['건강'],
        keywordMode: 'rotate',
        style: 'friendly',
        length: 'normal',
        scheduleType: 'daily',
        sendTime: '10:00',
        sendMode: 'auto',
        generationMode: 'keyword',
        targetType: 'all_sendable',
        senderNumberId: 9,
        startDate: '2026-01-01',
        occurrenceIndex: 1,
      },
    },
    occurrence: {
      id: 50,
      ai_status: 'GENERATED',
      message_body: '검토 대기 본문',
      approval_status: 'PENDING_APPROVAL',
      review_reason: 'promotional_check',
      run_id: null,
      keywords_used: ['건강'],
    },
  }

  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules') && sql.includes('deleted_at IS NULL')) {
        return { rowCount: 1, rows: [state.rule] }
      }
      if (sql.includes('FROM sms_ai_recurring_occurrences') && sql.includes('trigger_instance_key')) {
        return { rowCount: 1, rows: [state.occurrence] }
      }
      if (sql.includes('INSERT INTO sms_automation_runs')) {
        runInsertCount += 1
        return { rowCount: 1, rows: [{ id: 99 }] }
      }
      if (sql.includes('scheduler_locks')) {
        return { rowCount: 1, rows: [{ id: 1 }] }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  const result = await runAiRecurringRuleOccurrence(
    executor,
    { tenantId: 1, userId: 'u1', gaId: null },
    1,
    { scheduledAt: '2026-06-02T10:00:00+09:00', runType: 'MANUAL' },
  )

  assert.equal(runInsertCount, 0)
  assert.equal(result.reusedBody, true)
  assert.equal(result.pendingApproval, true)
})

test('existing-body retry — REJECTED approval must skip send phase', async () => {
  let runInsertCount = 0
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules') && sql.includes('deleted_at IS NULL')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 1,
              tenant_id: 1,
              user_id: 'u1',
              deleted_at: null,
              trigger_type: 'AI_RECURRING',
              send_time: '10:00',
              message_body: '{고객명}',
              created_at: new Date(),
              updated_at: new Date(),
              ai_recurring_config: {
                keywords: ['a'],
                sendMode: 'auto',
                targetType: 'all_sendable',
                senderNumberId: 9,
                scheduleType: 'daily',
                sendTime: '10:00',
                generationMode: 'keyword',
                startDate: '2020-01-01',
              },
            },
          ],
        }
      }
      if (sql.includes('FROM sms_ai_recurring_occurrences') && sql.includes('trigger_instance_key')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 2,
              ai_status: 'GENERATED',
              message_body: '본문',
              approval_status: 'REJECTED',
              run_id: null,
              keywords_used: [],
            },
          ],
        }
      }
      if (sql.includes('INSERT INTO sms_automation_runs')) {
        runInsertCount += 1
      }
      if (sql.includes('scheduler_locks')) {
        return { rowCount: 1, rows: [{ id: 1 }] }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  const result = await runAiRecurringRuleOccurrence(
    executor,
    { tenantId: 1, userId: 'u1', gaId: null },
    1,
    { scheduledAt: '2026-06-02T10:00:00+09:00', runType: 'MANUAL' },
  )

  assert.equal(runInsertCount, 0)
  assert.equal(result.skipped, true)
  assert.equal(result.reason, 'approval_rejected')
})

test('isCatchUpAllowedForConfigEdit — rule saved after slot blocks catch-up', () => {
  assert.equal(
    isCatchUpAllowedForConfigEdit('2026-06-02T10:20:00+09:00', '2026-06-02T10:00:00+09:00'),
    false,
  )
  assert.equal(
    isCatchUpAllowedForConfigEdit('2026-06-02T09:00:00+09:00', '2026-06-02T10:00:00+09:00'),
    true,
  )
})