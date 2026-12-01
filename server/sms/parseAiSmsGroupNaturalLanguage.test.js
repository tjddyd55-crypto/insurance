import assert from 'node:assert/strict'
import test from 'node:test'

import { validateAiSmsGroupInputText } from './parseAiSmsGroupNaturalLanguage.js'

test('rejects empty text', () => {
  const r = validateAiSmsGroupInputText('  ')
  assert.equal(r.ok, false)
  assert.equal(r.code, 'TEXT_REQUIRED')
})

test('rejects overly long text', () => {
  const r = validateAiSmsGroupInputText('가'.repeat(2001))
  assert.equal(r.ok, false)
  assert.equal(r.code, 'TEXT_TOO_LONG')
})