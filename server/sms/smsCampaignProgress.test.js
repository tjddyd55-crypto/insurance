import test from 'node:test'
import assert from 'node:assert/strict'
import { getSmsCampaignProgress } from './smsCampaignService.js'

const scope = { tenantId: 7, userId: 'owner' }
function executor(row) {
  return {
    async query(sql, args) {
      assert.match(sql, /c\.tenant_id = \$2 AND c\.user_id = \$3/)
      assert.match(sql, /r\.campaign_id = c\.id AND r\.tenant_id = c\.tenant_id/)
      assert.deepEqual(args, [42, 7, 'owner'])
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 }
    }
  }
}

test('bulk progress uses persisted recipient results including exclusions', async () => {
  const result = await getSmsCampaignProgress(executor({
    id: 42, status: 'sending', target_count: 198, skipped_count: 2,
    recipient_count: 200, accepted_count: 120, failed_count: 6, excluded_count: 2,
  }), scope, 42)
  assert.deepEqual(result, {
    id: 42, status: 'sending', totalCount: 200, processedCount: 128,
    acceptedCount: 120, failedCount: 6, excludedCount: 2, pendingCount: 72,
  })
})

test('a terminal status does not manufacture 100% if pending recipients remain', async () => {
  const result = await getSmsCampaignProgress(executor({
    id: 42, status: 'failed', target_count: 200, skipped_count: 0,
    recipient_count: 200, accepted_count: 0, failed_count: 20, excluded_count: 0,
  }), scope, 42)
  assert.equal(result.processedCount, 20)
  assert.equal(result.pendingCount, 180)
})

test('progress cannot reveal a campaign outside the owner scope', async () => {
  await assert.rejects(getSmsCampaignProgress(executor(null), scope, 42), { status: 404 })
})
