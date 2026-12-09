import test from 'node:test'
import assert from 'node:assert/strict'
import { generateAiRecurringMessageBody } from './smsAiRecurringGenerationService.js'
import { buildAiRecurringUserPrompt } from './smsAiRecurringPrompt.js'
import { assertNoCustomerPiiInAiPayload } from './smsAiRecurringContentPolicy.js'

test('prompt does not include customer PII fields', () => {
  const { prompt } = buildAiRecurringUserPrompt({
    keywords: ['건강검진'],
    keywordMode: 'rotate',
    style: 'friendly',
    length: 'normal',
    scheduledDateYmd: '2026-06-02',
    occurrenceIndex: 0,
  })
  assert.doesNotMatch(prompt, /\{고객명\}/)
  assert.doesNotMatch(prompt, /\d{6}-\d{7}/)
  assert.equal(assertNoCustomerPiiInAiPayload(prompt).ok, true)
})

test('generation uses one mock call per attempt cap', async () => {
  let calls = 0
  const result = await generateAiRecurringMessageBody(
    {
      keywords: ['보험'],
      keywordMode: 'rotate',
      style: 'friendly',
      length: 'normal',
      scheduledDateYmd: '2026-06-02',
      occurrenceIndex: 0,
      recentBodies: [],
    },
    {
      generateText: async () => {
        calls += 1
        return calls === 1 ? '안녕하세요 {고객명}님, 건강 챙기세요.' : '안녕하세요 {고객명}님, 보험은 일반 안내입니다.'
      },
    },
  )
  assert.equal(result.ok, true)
  assert.equal(calls, 1)
  assert.doesNotMatch(result.body, /\{고객명\}|\[고객명\]/)
})

test('forbidden phrase triggers regeneration then fails within cap', async () => {
  let calls = 0
  const result = await generateAiRecurringMessageBody(
    {
      keywords: ['보험'],
      keywordMode: 'rotate',
      style: 'friendly',
      length: 'normal',
      scheduledDateYmd: '2026-06-02',
      occurrenceIndex: 0,
    },
    {
      generateText: async () => {
        calls += 1
        return '보험금 지급 보장됩니다 {고객명}'
      },
    },
  )
  assert.equal(result.ok, false)
  assert.ok(calls <= 3)
})

test('all requested topics and instructions reach the prompt even on legacy rotate rules', () => {
  const result = buildAiRecurringUserPrompt({ keywords: ['항암호르몬치료', '2026년 마감'], keywordMode: 'rotate', style: 'insurance', length: 'normal', scheduledDateYmd: '2026-12-09', occurrenceIndex: 0, extraInstructions: '보험료 변경 안내' })
  assert.deepEqual(result.selectedKeywords, ['항암호르몬치료', '2026년 마감'])
  assert.match(result.prompt, /항암호르몬치료, 2026년 마감/)
  assert.match(result.prompt, /보험료 변경 안내/)
})


test('insurance deadline guidance prioritizes substance and omits seasonal greeting instructions', () => {
  const { prompt } = buildAiRecurringUserPrompt({ keywords: ['항암호르몬치료', '2026년 마감'], keywordMode: 'combine', style: 'insurance', length: 'short', seasonLabel: '겨울', scheduledDateYmd: '2026-12-09', occurrenceIndex: 0, extraInstructions: '보장한도 제한, 환급률 하락, 항암호르몬 치료 한도 올해 마지막' })
  assert.match(prompt, /인사말 없이 핵심부터/)
  assert.match(prompt, /2026년 말까지의 조건/)
  assert.match(prompt, /고객용 본문에/)
  assert.match(prompt, /자료로 확인된 경우에만 단정/)
  assert.doesNotMatch(prompt, /계절\/시기: 겨울/)
})
