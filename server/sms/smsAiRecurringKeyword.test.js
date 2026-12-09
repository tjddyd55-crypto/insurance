import test from 'node:test'
import assert from 'node:assert/strict'
import { selectKeywordsForOccurrence } from './smsAiRecurringKeyword.js'

test('rotate single keyword wraps', () => {
  const a = selectKeywordsForOccurrence(['보험'], 0, 'rotate')
  const b = selectKeywordsForOccurrence(['보험'], 1, 'rotate')
  assert.equal(a.primary, '보험')
  assert.equal(b.primary, '보험')
})

test('rotate multiple keywords', () => {
  assert.equal(selectKeywordsForOccurrence(['a', 'b', 'c'], 1, 'rotate').primary, 'b')
  assert.equal(selectKeywordsForOccurrence(['a', 'b', 'c'], 3, 'rotate').primary, 'a')
})

test('combine selects all keywords', () => {
  const r = selectKeywordsForOccurrence(['a', 'b', 'c', 'd'], 1, 'combine')
  assert.equal(r.mode, 'combine')
  assert.deepEqual(r.selected, ['b', 'c', 'd', 'a'])
})