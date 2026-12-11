import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listScheduledMessageRuns } from './smsScheduledMessageService.js'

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
