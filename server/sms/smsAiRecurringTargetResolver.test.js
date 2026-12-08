import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const schemaSource = readFileSync(
  fileURLToPath(new URL('./ensureSmsModuleSchema.js', import.meta.url)),
  'utf8',
)
const resolverSource = readFileSync(
  fileURLToPath(new URL('./smsAiRecurringTargetResolver.js', import.meta.url)),
  'utf8',
)

/**
 * @param {string} table
 */
function extractSmsModuleTableColumns(table) {
  const columns = new Set()
  const createIdx = schemaSource.indexOf(`CREATE TABLE IF NOT EXISTS ${table}`)
  if (createIdx >= 0) {
    const slice = schemaSource.slice(createIdx, createIdx + 4000)
    for (const match of slice.matchAll(
      /^\s*([a-z_][a-z0-9_]*)\s+(?:BIGSERIAL|BIGINT|INTEGER|TEXT|JSONB|BOOLEAN|DATE|TIMESTAMPTZ)/gim,
    )) {
      columns.add(match[1].toLowerCase())
    }
  }
  const alterRe = new RegExp(
    `ALTER TABLE ${table}[\\s\\S]*?ADD COLUMN IF NOT EXISTS ([a-z_][a-z0-9_]*)`,
    'gi',
  )
  let alterMatch
  while ((alterMatch = alterRe.exec(schemaSource)) !== null) {
    columns.add(alterMatch[1].toLowerCase())
  }
  return columns
}

/**
 * @param {string} source
 * @param {RegExp} selectRe
 */
function extractSelectColumnNames(source, selectRe) {
  const match = source.match(selectRe)
  assert.ok(match, 'expected SELECT block in resolver source')
  return match[1]
    .split(',')
    .map((part) => part.trim().replace(/\s+as\s+[a-z_][a-z0-9_]*/i, '').split(/\s+/).pop())
    .filter(Boolean)
    .map((name) => name.toLowerCase())
}

test('ai recurring target resolver only selects columns defined in sms module schema', () => {
  const groupColumns = extractSmsModuleTableColumns('sms_recipient_groups')
  assert.ok(groupColumns.has('ai_query'), 'schema should define ai_query on sms_recipient_groups')

  const selected = extractSelectColumnNames(
    resolverSource,
    /SELECT\s+([\s\S]*?)\s+FROM sms_recipient_groups/i,
  )

  for (const column of selected) {
    assert.ok(
      groupColumns.has(column),
      `sms_recipient_groups.${column} is selected but not created in ensureSmsModuleSchema.js`,
    )
  }
  assert.equal(selected.includes('medical_filter_meta'), false)
})