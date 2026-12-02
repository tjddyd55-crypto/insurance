import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const RUNS_SCHEMA_COLUMNS = new Set([
  'id',
  'tenant_id',
  'ga_id',
  'user_id',
  'rule_id',
  'run_type',
  'run_mode',
  'base_date',
  'target_date',
  'scheduled_send_time',
  'status',
  'total_count',
  'sendable_count',
  'excluded_count',
  'success_count',
  'failed_count',
  'skipped_duplicate_count',
  'started_at',
  'finished_at',
  'error_message',
  'created_at',
  'updated_at',
])

test('occurrence history SQL only references sms_automation_runs columns that exist in schema', () => {
  const source = fs.readFileSync(
    path.join(__dirname, 'smsAiRecurringOccurrenceHistoryService.js'),
    'utf8',
  )
  assert.doesNotMatch(source, /run\.summary/)
  const runRefs = [...source.matchAll(/\brun\.([a-z_]+)/g)].map((m) => m[1])
  for (const col of runRefs) {
    assert.ok(
      RUNS_SCHEMA_COLUMNS.has(col),
      `unexpected run column reference: run.${col}`,
    )
  }
})