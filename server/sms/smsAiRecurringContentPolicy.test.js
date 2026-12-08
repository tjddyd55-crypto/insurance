import assert from 'node:assert/strict'
import test from 'node:test'
import { validateGeneratedSmsBody } from './smsAiRecurringContentPolicy.js'

test('generic insurance category keywords pass without reference corpus', () => {
  const r = validateGeneratedSmsBody(
    '안녕하세요 {고객명}. 자동차보험 만기와 상령일을 함께 확인해 보세요.',
    'normal',
    { referenceCorpus: '', ruleKeywords: ['자동차보험', '상령일'] },
  )
  assert.equal(r.ok, true)
})

test('branded product name fails without reference corpus', () => {
  const r = validateGeneratedSmsBody(
    '안녕하세요 {고객명}. (무)가상든든간병보험 안내입니다.',
    'normal',
    { referenceCorpus: '', ruleKeywords: ['간병보험'] },
  )
  assert.equal(r.ok, false)
  assert.equal(r.code, 'product_without_reference')
})

test('insurer company name fails when absent from references', () => {
  const r = validateGeneratedSmsBody(
    '안녕 {고객명}. 가상A생명에서 안내드립니다.',
    'normal',
    { referenceCorpus: '간병보험 보장 안내 일반', ruleKeywords: ['간병보험'] },
  )
  assert.equal(r.ok, false)
  assert.equal(r.code, 'uncited_product')
})