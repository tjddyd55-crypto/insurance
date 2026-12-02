import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('previewSmsAiRecipientGroup은 병력 필터에 scope를 전달한다', () => {
  const source = readFileSync(new URL('./aiSmsRecipientGroupService.js', import.meta.url), 'utf8')
  const previewBlock = source.slice(
    source.indexOf('export async function previewSmsAiRecipientGroup'),
    source.indexOf('function aiGroupSaveRejectionMessage'),
  )
  assert.match(
    previewBlock,
    /applyAiSmsGroupMedicalFilter\(\s*pool\s*,\s*scope\s*,\s*search\.customerIds\s*\)/,
  )
})