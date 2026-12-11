import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeReferenceDerivedText, splitReferencePasteBlocks } from './smsAiReferenceMaterialSanitize.js'
import { selectReferenceMaterialsForGeneration } from './smsAiReferenceMaterialSelect.js'
import { buildReferenceSnippetForAi } from './smsAiReferenceMaterialSnippet.js'
import { assessGeneratedMessageCompliance, stripAiAdvertisementLines } from './smsAiRecurringCompliance.js'
import { validateGeneratedSmsBody } from './smsAiRecurringContentPolicy.js'
import { listCatchUpSendTimes } from './smsAiRecurringScheduler.js'
import { hashAiRecurringPreviewConfig, readPreviewCache } from './smsAiRecurringPreviewCache.js'
import { generateAiRecurringMessageBody } from './smsAiRecurringGenerationService.js'
import { runAiRecurringRuleOccurrence } from './smsAiRecurringExecutionService.js'

test('sanitize derived text removes internal sales and planner contact lines', () => {
  const raw = '안내입니다.\n설계사 홍길동 연락 010-9999-8888\n시상 수당 안내(내부용)'
  const clean = sanitizeReferenceDerivedText(raw)
  assert.doesNotMatch(clean, /시상/)
  assert.doesNotMatch(clean, /010-9999/)
})

test('reference period is hard filter not only bonus score', () => {
  const rows = selectReferenceMaterialsForGeneration(
    [
      {
        id: 1,
        insurer: 'A',
        product: 'p',
        topic: '갑상선',
        keywords: ['갑상선'],
        summary: '갑상선 검진',
        customerUsableInfo: '',
        normalizedText: '갑상선',
        status: 'available',
        updatedAt: '2020-01-01T00:00:00.000Z',
      },
    ],
    { keywords: ['갑상선'], periodDays: 30, nowYmd: '2026-06-02' },
  )
  assert.equal(rows.length, 0)
})

test('reference select keeps the newest row per insurer, product and topic', () => {
  const rows = selectReferenceMaterialsForGeneration(
    [
      {
        id: 1,
        insurer: 'A',
        product: 'p',
        topic: '건강관리',
        keywords: ['건강'],
        summary: 'old',
        normalizedText: 'old',
        status: 'available',
        effectiveFrom: '2026-01-01',
        updatedAt: '2026-05-01T00:00:00.000Z',
      },
      {
        id: 2,
        insurer: 'A',
        product: 'p',
        topic: '건강관리',
        keywords: ['건강'],
        summary: 'new',
        normalizedText: 'new',
        status: 'available',
        effectiveFrom: '2026-06-01',
        updatedAt: '2026-05-15T00:00:00.000Z',
      },
      {
        id: 3,
        insurer: 'A',
        product: 'p',
        topic: '건강검진',
        keywords: ['건강'],
        summary: '별도 주제',
        status: 'available',
        effectiveFrom: '2026-05-01',
      },
    ],
    { keywords: ['건강'], periodDays: null, nowYmd: '2026-06-02' },
  )
  assert.deepEqual(rows.map((row) => row.id).sort((a, b) => a - b), [2, 3])
})

test('snippet prefers summary and customerUsableInfo over raw normalized text', () => {
  const snippet = buildReferenceSnippetForAi({
    summary: '핵심 요약',
    customerUsableInfo: '고객 활용 정보',
    normalizedText: '원문 전체',
  })
  assert.match(snippet, /핵심 요약/)
  assert.match(snippet, /고객 활용/)
  assert.doesNotMatch(snippet, /원문 전체/)
})

test('validate rejects premium amount without reference corpus', () => {
  const r = validateGeneratedSmsBody('안녕 {고객명} 월 3만원입니다', 'normal', { referenceCorpus: '' })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'amount_without_reference')
})

test('compliance flags promotional body for review under auto', () => {
  const r = assessGeneratedMessageCompliance('한정 할인 이벤트 안내 {고객명}', [])
  assert.equal(r.requiresReview, true)
  assert.match(String(r.reviewReason), /promotional/)
})

test('stripAiAdvertisementLines removes ad header lines', () => {
  const body = stripAiAdvertisementLines('(광고)표시\n안녕 {고객명}\n무료거부 0808811258')
  assert.doesNotMatch(body, /\(광고\)/)
  assert.doesNotMatch(body, /무료거부/)
})

test('three insurer paste splits into three blocks', () => {
  const paste = '[A사]\n상품1\n\n[B사]\n상품2\n\n[C사]\n상품3'
  assert.equal(splitReferencePasteBlocks(paste).length, 3)
})

test('preview cache hits for same config hash and date', () => {
  const config = {
    keywords: ['건강'],
    keywordMode: 'rotate',
    style: 'friendly',
    length: 'normal',
    generationMode: 'mixed',
    referencePeriodDays: 30,
    targetType: 'all_sendable',
    groupId: null,
    occurrenceIndex: 0,
  }
  const hash = hashAiRecurringPreviewConfig(config)
  const cached = readPreviewCache(config, '2026-06-02', {
    configHash: hash,
    dateYmd: '2026-06-02',
    body: '캐시 본문 {고객명}',
    keywords: ['건강'],
    referenceSources: [],
  })
  assert.ok(cached)
  assert.equal(cached.messageBody, '캐시 본문 {고객명}')
})

test('catch-up window lists prior 60 minutes', () => {
  const times = listCatchUpSendTimes('10:30')
  assert.ok(times.includes('10:29'))
  assert.ok(times.includes('09:31'))
  assert.equal(times.includes('09:29'), false)
})

test('generation uses exactly one AI call for many targets', async () => {
  let calls = 0
  const sendable = Array.from({ length: 1000 }, (_, i) => ({
    customerId: i + 1,
    name: '고객',
    phone: '01010002000',
    insuranceAge: 40,
    gender: 'male',
  }))
  const state = {
    rule: {
      id: 1,
      ruleName: '대량',
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      is_active: true,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      next_scheduled_at: null,
      last_run_at: null,
      last_run_status: null,
      ai_recurring_config: {
        keywords: ['건강'],
        keywordMode: 'rotate',
        style: 'friendly',
        length: 'normal',
        scheduleType: 'daily',
        sendTime: '10:00',
        sendMode: 'confirm',
        generationMode: 'keyword',
        targetType: 'all_sendable',
        senderNumberId: 9,
        startDate: '2020-01-01',
        occurrenceIndex: 0,
      },
    },
  }

  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules') && sql.includes('deleted_at IS NULL')) {
        return { rowCount: 1, rows: [state.rule] }
      }
      if (sql.includes('FROM customers') || sql.includes('search')) {
        return {
          rowCount: sendable.length,
          rows: sendable.map((c) => ({
            id: c.customerId,
            name: c.name,
            phone: c.phone,
            gender: c.gender,
            insurance_age: c.insuranceAge,
            birth_date: null,
            ssn: null,
            next_age_date: null,
            created_at: new Date(),
          })),
        }
      }
      if (sql.includes('sms_opt_out')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('FROM sms_ai_recurring_occurrences') && sql.includes('trigger_instance_key')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('INSERT INTO sms_ai_recurring_occurrences')) {
        return { rowCount: 1, rows: [{ id: 501 }] }
      }
      if (sql.includes('scheduler_locks')) {
        return { rowCount: 1, rows: [{ id: 1 }] }
      }
      if (sql.includes('UPDATE sms_ai_recurring_occurrences')) {
        return { rowCount: 1, rows: [] }
      }
      if (sql.includes('UPDATE sms_automation_rules')) {
        return { rowCount: 1, rows: [] }
      }
      if (sql.includes('message_body') && sql.includes('ORDER BY')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('sms_ai_reference_materials')) {
        return { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  const genCalls = { n: 0 }
  await runAiRecurringRuleOccurrence(
    executor,
    { tenantId: 1, userId: 'u1', gaId: null },
    1,
    {
      runType: 'MANUAL',
      scheduledAt: '2026-06-02T10:00:00+09:00',
      generationDeps: {
        generateText: async () => {
          genCalls.n += 1
          return '안녕하세요 {고객명} 건강을 챙기세요.'
        },
      },
    },
  )
  assert.equal(genCalls.n, 1)
})

test('no sendable targets skips without AI call', async () => {
  let calls = 0
  const state = {
    rule: {
      id: 3,
      ruleName: '빈 대상',
      tenant_id: 1,
      user_id: 'u1',
      deleted_at: null,
      trigger_type: 'AI_RECURRING',
      is_active: true,
      send_time: '10:00',
      message_body: '{고객명}',
      created_at: new Date(),
      updated_at: new Date(),
      ai_recurring_config: {
        keywords: ['건강'],
        keywordMode: 'rotate',
        style: 'friendly',
        length: 'normal',
        scheduleType: 'daily',
        sendTime: '10:00',
        sendMode: 'auto',
        generationMode: 'keyword',
        targetType: 'all_sendable',
        senderNumberId: 9,
        startDate: '2020-01-01',
        occurrenceIndex: 0,
      },
    },
  }
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_automation_rules')) {
        return { rowCount: 1, rows: [state.rule] }
      }
      if (sql.includes('FROM customers')) {
        return { rowCount: 0, rows: [] }
      }
      if (sql.includes('INSERT INTO sms_ai_recurring_occurrences')) {
        return { rowCount: 1, rows: [{ id: 77 }] }
      }
      if (sql.includes('scheduler_locks')) {
        return { rowCount: 1, rows: [{ id: 1 }] }
      }
      if (sql.includes('UPDATE sms_ai_recurring_occurrences') || sql.includes('UPDATE sms_automation_rules')) {
        return { rowCount: 1, rows: [] }
      }
      if (sql.includes('sms_opt_out')) {
        return { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  const result = await runAiRecurringRuleOccurrence(
    executor,
    { tenantId: 1, userId: 'u1' },
    3,
    {
      runType: 'MANUAL',
      scheduledAt: '2026-06-02T10:00:00+09:00',
      generationDeps: {
        generateText: async () => {
          calls += 1
          return 'fail'
        },
      },
    },
  )
  assert.equal(result.reason, 'no_sendable_targets')
  assert.equal(calls, 0)
})

test('standalone generation still one call', async () => {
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
        return '안녕 {고객명} 일반 건강 안내입니다.'
      },
    },
  )
  assert.equal(result.ok, true)
  assert.equal(calls, 1)
})