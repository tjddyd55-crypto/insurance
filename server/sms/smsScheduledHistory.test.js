import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listScheduledMessageRuns, updateScheduledMessage } from './smsScheduledMessageService.js'

test('scheduled history preserves tenant and owner boundaries and returns numeric totals', async () => {
  const rows = await listScheduledMessageRuns({
    async query(sql, params) {
      assert.deepEqual(params, [2, 'owner-a', 5])
      assert.match(sql, /r\.tenant_id = \$1 AND r\.user_id = \$2 AND r\.scheduled_message_id = \$3/)
      assert.match(sql, /s\.tenant_id = r\.tenant_id AND s\.user_id = r\.user_id/)
      return { rows: [{ id: 'execution', scheduled_run_at: new Date('2026-12-11T01:00:00Z'), status: 'completed',
        total_count: '5', queued_count: '4', sent_count: '3', failed_count: '1', skipped_count: '1', campaign_id: '9' }] }
    },
  }, { tenantId: 2, userId: 'owner-a' }, 5)
  assert.deepEqual(rows, [{ id: 'execution', scheduledAt: '2026-12-11T01:00:00.000Z', status: 'completed',
    totalCount: 5, queuedCount: 4, sentCount: 3, failedCount: 1, skippedCount: 1, campaignId: 9 }])
})

test('a single future reservation can be paused without requiring a new date', async () => {
  const row = { id: 5, status: 'active', schedule_type: 'once', send_date: new Date(2040, 0, 5),
    name: '예약', message_body: '본문', recipient_group_id: 9, send_time: '09:00',
    created_at: new Date(), updated_at: new Date() }
  const result = await updateScheduledMessage({
    async query(sql, params) {
      if (sql.includes('SELECT *')) return { rowCount: 1, rows: [row] }
      assert.match(sql, /UPDATE sms_scheduled_messages/)
      assert.equal(params[8], '2040-01-05')
      assert.equal(params[14], null)
      assert.equal(params[15], 'paused')
      return { rowCount: 1, rows: [{ ...row, status: 'paused' }] }
    },
  }, { tenantId: 2, userId: 'owner-a' }, 5, { enabled: false })
  assert.equal(result.status, 'paused')
  assert.equal(result.sendDate, '2040-01-05')
})
