import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const GUARD_FILES = [
  'lib/customerRowMap.js',
  'reminders/reminderQuery.js',
  'services/userNotificationService.js',
  'services/taCallService.js',
  'sms/smsRecipientSearchService.js',
  'sms/smsCampaignService.js',
  'sms/smsAutomationPreviewService.js',
  'index.js',
  'customers/insertCustomerForImport.js',
  'lib/customerStructuredListFilters.js',
  'ai-assistant/query-engine/genericCustomerQueryEngine.js',
]

const RAW_RANGE = /\bc\.next_age_date\s*(>=|<=|>|<)/

test('server read paths do not filter on raw c.next_age_date ranges', () => {
  const violations = []
  for (const rel of GUARD_FILES) {
    const full = path.join(root, rel)
    const text = fs.readFileSync(full, 'utf8')
    if (RAW_RANGE.test(text)) {
      violations.push(rel)
    }
  }
  assert.deepEqual(violations, [])
})