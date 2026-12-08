import assert from 'node:assert/strict'
import test from 'node:test'
import { previewAiRecurringMessage } from './smsAiRecurringPreviewService.js'

const BASE_RULE_ROW = {
  id: 1,
  trigger_type: 'AI_RECURRING',
  rule_name: '테스트',
  is_active: true,
  send_time: '10:00',
  message_body: '{고객명}',
  created_at: new Date('2026-01-01T00:00:00.000Z'),
  updated_at: new Date('2026-01-01T00:00:00.000Z'),
  next_scheduled_at: null,
  last_run_at: null,
  last_run_status: null,
  ai_recurring_config: {
    keywords: ['자동차보험'],
    keywordMode: 'rotate',
    style: 'friendly',
    length: 'normal',
    scheduleType: 'weekly',
    sendTime: '10:00',
    sendMode: 'confirm',
    generationMode: 'keyword',
    referencePeriodDays: 30,
    targetType: 'ai_group',
    groupId: 9,
    senderNumberId: 9,
    startDate: '2026-01-01',
    occurrenceIndex: 0,
    weekdays: [1],
    monthDay: 1,
    intervalN: 1,
    anchorStartDate: '2026-01-01',
  },
}

function makeExecutor() {
  return {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules') && sql.includes('deleted_at IS NULL')) {
        return { rowCount: 1, rows: [BASE_RULE_ROW] }
      }
      if (sql.includes('FROM sms_recipient_groups')) {
        const err = new Error('column "medical_filter_meta" does not exist')
        err.code = '42703'
        err.publicMessage = '선택한 그룹을 조회할 수 없습니다.'
        throw err
      }
      return { rowCount: 0, rows: [] }
    },
  }
}

test('preview returns targetError when target resolution fails', async () => {
  const preview = await previewAiRecurringMessage(
    makeExecutor(),
    { tenantId: 1, userId: 'u1' },
    1,
    {
      generationDeps: {
        generateText: async () => '안녕하세요 {고객명}',
      },
    },
  )

  assert.ok(preview.targetError)
  assert.equal(preview.targetCounts.sendable, 0)
  assert.equal(preview.targetCounts.matched, 0)
})

test('preview returns empty message body when generation fails', async () => {
  const preview = await previewAiRecurringMessage(
    makeExecutor(),
    { tenantId: 1, userId: 'u1' },
    1,
    {
      generationDeps: {
        generateText: async () => {
          throw Object.assign(new Error('openai_down'), {
            publicMessage: 'AI 문자 생성에 실패했습니다.',
          })
        },
      },
    },
  )

  assert.equal(preview.messageBody, '')
  assert.ok(preview.generationError)
  assert.ok(preview.targetError)
})