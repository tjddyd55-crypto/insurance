import assert from 'node:assert/strict'
import { test, beforeEach, afterEach } from 'node:test'
import OpenAI from 'openai'
import * as XLSX from 'xlsx'

import {
  __resetExcelAiConvertJobsForTests,
  __setExcelAiConvertJobStoreForTests,
  createExcelAiConvertJob,
  getExcelAiConvertJobForUser,
  retryFailedExcelAiConvertJob,
} from './excelAiConvertJobs.js'
import { createExcelAiConvertMemoryJobStore } from './excelAiConvertMemoryJobStore.js'
import {
  runExcelAiConvertWorkerTick,
  waitExcelAiConvertWorkerIdle,
  __getExcelAiConvertWorkerActiveCount,
  __stopExcelAiConvertWorkerForTests,
} from './excelAiConvertWorker.js'
import { CHUNK_MAX_ATTEMPTS, resolveExcelAiConvertJobMaxMs, TABULAR_CHUNK_ROWS } from './excelAiConvertJobLimits.js'
import { FINISHED_JOB_TTL_MS } from './excelAiConvertJobLimits.js'
import { extractUnstructuredSheets } from './unstructuredExtract.js'
import { convertCustomerExcelWithAi } from './convertService.js'
import {
  buildSyntheticTabularWorkbookBuffer,
  buildSyntheticUnstructuredMemoWorkbookBuffer,
} from './scripts/generateSyntheticBulkWorkbook.mjs'
import { notifyExcelAiConvertJobFinishedIfNeeded } from './excelAiConvertNotifications.js'
import { USER_NOTIFICATION_TYPES } from '../../notifications/userNotificationTypes.js'

const savedEnv = { ...process.env }

beforeEach(() => {
  __resetExcelAiConvertJobsForTests()
  __stopExcelAiConvertWorkerForTests()
  process.env.OPENAI_ENABLED = 'true'
  process.env.OPENAI_API_KEY = 'test-key'
  process.env.OPENAI_MODEL = 'test-model'
  process.env.OPENAI_ALLOW_PRODUCTION = 'true'
})

afterEach(() => {
  __resetExcelAiConvertJobsForTests()
  __stopExcelAiConvertWorkerForTests()
  Object.assign(process.env, savedEnv)
})

function tabularXlsx(rows, sheetName = '고객목록') {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([['고객명', '핸드폰', '주민번호'], ...rows]),
    sheetName,
  )
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

async function drainWorker(store, env = process.env) {
  await waitExcelAiConvertWorkerIdle(store, env, 60_000)
}

function unstructuredRowsFromOpenAiRequestBody(body) {
  const userMessage = body?.input?.find((item) => item?.role === 'user')
  const userContent =
    typeof userMessage?.content === 'string'
      ? userMessage.content
      : userMessage?.content?.find((part) => part?.type === 'input_text')?.text
  if (!userContent) {
    return []
  }
  let payload
  try {
    payload = JSON.parse(userContent)
  } catch {
    return []
  }
  const cells = Array.isArray(payload?.cells) ? payload.cells : []
  return cells.map((cell) => {
    const text = String(cell?.text ?? '')
    const nameMatch = text.match(/-이름:\s*(\S+)/)
    const phoneMatch = text.match(/휴대폰:\s*([\d-]+)/)
    return {
      name: nameMatch?.[1] ?? 'unknown',
      phone: phoneMatch?.[1] ?? '',
      sourceSheet: cell.sheet,
      sourceCellRef: cell.cellRef,
    }
  })
}

function installSyntheticUnstructuredOpenAiMock(t) {
  return t.mock.method(OpenAI.prototype, 'post', (_url, sdkOptions) => {
    const body = sdkOptions?.body ?? sdkOptions
    const rows = unstructuredRowsFromOpenAiRequestBody(body)
    const outputText = JSON.stringify({ rows })
    return {
      _thenUnwrap: (convert) =>
        Promise.resolve(
          convert({
            id: 'mock-response',
            status: 'completed',
            output: [{ type: 'message', content: [{ type: 'output_text', text: outputText }] }],
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
        ),
    }
  })
}

function createMockNotificationPool(updateReturnsJob = true) {
  /** @type {Array<{ sql: string, params?: unknown[] }>} */
  const queries = []
  let insertCount = 0
  const client = {
    async query(sql, params) {
      queries.push({ sql: String(sql), params })
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] }
      }
      if (String(sql).includes('UPDATE excel_ai_convert_jobs')) {
        return updateReturnsJob ? { rows: [{ job_id: params?.[0] }] } : { rows: [] }
      }
      if (String(sql).includes('INSERT INTO notifications')) {
        insertCount += 1
        return { rows: [] }
      }
      return { rows: [] }
    },
    release() {},
  }
  const pool = {
    connect: async () => client,
  }
  return { pool, queries, getInsertCount: () => insertCount }
}

test('memory job store persists chunks and completes tabular job', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)

  const buffer = tabularXlsx([['홍길동', '01012345678', '8001011234567']])
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 2,
    buffer,
    originalFileName: 't.xlsx',
  })
  await drainWorker(store)
  const job = await getExcelAiConvertJobForUser(created.jobId, { userId: 1, gaId: 2 })
  assert.equal(job?.status, 'completed')
  assert.ok(job?.result?.fileBase64)
  const raw = store.__getRaw(created.jobId)
  assert.equal(raw.source_file, null)
})

test('completed chunks clear input_payload immediately', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = tabularXlsx([['홍길동', '01011112222', '9001011234567']])
  const created = await createExcelAiConvertJob({ userId: 1, gaId: 1, buffer, originalFileName: 'a.xlsx' })
  await drainWorker(store)
  const chunks = store.__getChunks(created.jobId)
  for (const c of chunks) {
    if (c.status === 'completed') {
      assert.equal(c.input_payload, null)
      assert.ok(c.result_payload)
    }
  }
})

test('lease prevents duplicate concurrent claims', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  const buffer = tabularXlsx([
    ['일번', '01011110001', '9001011234567'],
    ['이번', '01011110002', '9001012234567'],
  ])
  await store.createJob({ userId: 1, gaId: 1, buffer, originalFileName: 'lease.xlsx' })
  const first = store.claimNextChunk()
  const second = store.claimNextChunk()
  assert.ok(first)
  if (second) {
    assert.notEqual(first.chunk.chunk_index, second.chunk.chunk_index)
  }
})

test('retry-failed only resets failed chunks', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = tabularXlsx([
    ['홍길동', '01012345678', '8001011234567'],
    ['김철수', '01098765432', '9001012234567'],
  ])
  const created = await store.createJob({ userId: 1, gaId: 1, buffer, originalFileName: 'retry.xlsx' })
  const chunks = store.__getChunks(created.jobId)
  assert.ok(chunks.length >= 1)
  const failedChunk = chunks[chunks.length - 1]
  failedChunk.status = 'failed'
  failedChunk.attempts = 4
  failedChunk.input_payload = failedChunk.input_payload ?? { headers: ['고객명', '핸드폰', '주민번호'], rows: [] }
  const raw = store.__getRaw(created.jobId)
  raw.status = 'partial_failed'
  raw.failed_chunks = 1
  raw.completed_chunks = chunks.length - 1
  raw.total_chunks = chunks.length
  raw._createdMs = Date.now() - 7 * 3600000
  raw.expires_at = new Date(Date.now() + 5000).toISOString()
  const retryStart = Date.now()
  await store.retryFailedChunks(created.jobId, { userId: 1, gaId: 1 })
  assert.ok(raw._createdMs >= retryStart)
  assert.equal(raw.expires_at, null)
  const after = store.__getChunks(created.jobId).find((c) => c.chunk_index === failedChunk.chunk_index)
  assert.equal(after?.status, 'pending')
  const stillDone = store.__getChunks(created.jobId).filter((c) => c.status === 'completed').length
  assert.equal(stillDone, chunks.length - 1)
})

test('cross userId and gaId isolation', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = tabularXlsx([['홍길동', '01012345678', '8001011234567']])
  const created = await createExcelAiConvertJob({ userId: 10, gaId: 20, buffer, originalFileName: 'iso.xlsx' })
  assert.equal(await getExcelAiConvertJobForUser(created.jobId, { userId: 11, gaId: 20 }), null)
  assert.equal(await getExcelAiConvertJobForUser(created.jobId, { userId: 10, gaId: 21 }), null)
})

test('deterministic tabular path uses zero OpenAI calls', async () => {
  let aiCalls = 0
  const buffer = tabularXlsx([
    ['홍길동', '01012345678', '8001011234567'],
    ['김철수', '01098765432', '9001012234567'],
  ])
  await convertCustomerExcelWithAi(buffer, {
    originalFileName: 'det.xlsx',
    callOpenAi: async () => {
      aiCalls += 1
      return { outputText: '{}' }
    },
  })
  assert.equal(aiCalls, 0)
})

test('TTL purge removes expired finished jobs', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = tabularXlsx([['홍길동', '01012345678', '8001011234567']])
  const created = await createExcelAiConvertJob({ userId: 1, gaId: 1, buffer, originalFileName: 'ttl.xlsx' })
  await drainWorker(store)
  const raw = store.__getRaw(created.jobId)
  raw.expires_at = new Date(Date.now() - 1000).toISOString()
  store.purgeExpired(Date.now())
  assert.equal(store.__getRaw(created.jobId), undefined)
  assert.ok(FINISHED_JOB_TTL_MS > 0)
})

test('worker respects unstructured batch concurrency cap', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  process.env.EXCEL_AI_CONVERT_CONCURRENCY = '3'
  process.env.EXCEL_AI_CONVERT_TEST_CHUNK_DELAY_MS = '60'

  const matrix = Array.from({ length: 8 }, (_, i) => [
    `-이름: 테스트${i}\n휴대폰: 010-1111-${String(i).padStart(4, '0')}`,
  ])
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(matrix), '메모')
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
  await store.createJob({ userId: 'u1', gaId: 1, buffer, originalFileName: 'par.xlsx' })
  let peak = 0
  const sample = setInterval(() => {
    peak = Math.max(peak, __getExcelAiConvertWorkerActiveCount(store))
  }, 5)
  await drainWorker(store)
  clearInterval(sample)
  delete process.env.EXCEL_AI_CONVERT_TEST_CHUNK_DELAY_MS
  assert.ok(peak <= 3, `expected worker active peak <= 3, saw ${peak}`)
})

test('completed chunk is not reprocessed after worker resumes', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = tabularXlsx([['홍길동', '01012345678', '8001011234567']])
  const created = await store.createJob({ userId: 'u1', gaId: 1, buffer, originalFileName: 'resume.xlsx' })
  await drainWorker(store)
  const chunksAfter = store.__getChunks(created.jobId)
  const completedAt = new Map(
    chunksAfter.filter((c) => c.status === 'completed').map((c) => [c.chunk_index, c.attempts]),
  )
  await runExcelAiConvertWorkerTick(store)
  const chunksAgain = store.__getChunks(created.jobId)
  for (const c of chunksAgain) {
    if (c.status === 'completed') {
      assert.equal(c.attempts, completedAt.get(c.chunk_index))
    }
  }
})

test('exhausted running chunk is finalized after lease expiry', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  const buffer = tabularXlsx([['홍길동', '01012345678', '8001011234567']])
  const created = await store.createJob({ userId: 'u1', gaId: 1, buffer, originalFileName: 'stuck.xlsx' })
  const chunk = store.__getChunks(created.jobId)[0]
  chunk.status = 'running'
  chunk.attempts = CHUNK_MAX_ATTEMPTS
  chunk.lease_expires_at = new Date(Date.now() - 1000).toISOString()
  await store.reconcileJobsAndChunks()
  assert.equal(chunk.status, 'failed')
  await drainWorker(store)
  const job = await store.getJobForUser(created.jobId, { userId: 'u1', gaId: 1 })
  assert.ok(job?.status === 'partial_failed' || job?.status === 'failed' || job?.status === 'completed')
})

test('mapping terminal failure fails dependent row chunks', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['이름컬럼', '연락처컬럼', '식별컬럼'],
      ['홍길동', '01012345678', '8001011234567'],
    ]),
    '데이터',
  )
  const buffer2 = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
  const created = await store.createJob({ userId: 'u1', gaId: 1, buffer: buffer2, originalFileName: 'mapfail.xlsx' })
  const chunks = store.__getChunks(created.jobId)
  const mapping = chunks.find((c) => c.kind === 'tabular_mapping')
  assert.ok(mapping, 'expected tabular_mapping chunk')
  mapping.status = 'running'
  mapping.lease_owner = store.instanceId
  mapping.attempts = CHUNK_MAX_ATTEMPTS
  await store.failChunk(created.jobId, mapping.chunk_index, {
    last_error_code: 'MAP_FAIL',
    message: '매핑 실패',
    status: 502,
  })
  const rowChunks = store.__getChunks(created.jobId).filter((c) => c.kind === 'tabular_rows')
  for (const c of rowChunks) {
    assert.equal(c.status, 'failed')
  }
})

test('zero-chunk job completes immediately', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['고객번호', '이름', '주민등록번호', '휴대전화', '생년월일', '성별'],
    ]),
    '고객기본정보',
  )
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
  const created = await store.createJob({ userId: 'u1', gaId: 1, buffer, originalFileName: 'empty.xlsx' })
  const job = await store.getJobForUser(created.jobId, { userId: 'u1', gaId: 1 })
  assert.equal(job?.status, 'completed')
  assert.equal(store.__getRaw(created.jobId)?.total_chunks, 0)
})

test('job exceeding max duration fails remaining chunks', async () => {
  const store = createExcelAiConvertMemoryJobStore()
  process.env.EXCEL_AI_CONVERT_JOB_MAX_MS = '1'
  const buffer = tabularXlsx([['홍길동', '01012345678', '8001011234567']])
  const created = await store.createJob({ userId: 'u1', gaId: 1, buffer, originalFileName: 'ttl-job.xlsx' })
  const raw = store.__getRaw(created.jobId)
  raw._createdMs = Date.now() - resolveExcelAiConvertJobMaxMs(process.env) - 10
  await store.reconcileJobsAndChunks(process.env)
  const job = await store.getJobForUser(created.jobId, { userId: 'u1', gaId: 1 })
  assert.ok(['failed', 'partial_failed', 'completed'].includes(job?.status ?? ''))
})

function bulkJobTestEnv(overrides = {}) {
  const env = { ...process.env, ...overrides }
  delete env.EXCEL_AI_CONVERT_JOB_MAX_MS
  delete env.EXCEL_AI_CONVERT_TEST_CHUNK_DELAY_MS
  return env
}

test('synthetic 3000-row tabular bulk job completes with OpenAI disabled', async (t) => {
  const env = bulkJobTestEnv({ OPENAI_ENABLED: 'false', OPENAI_API_KEY: '' })
  let aiCalls = 0
  t.mock.method(OpenAI.prototype, 'post', () => {
    aiCalls += 1
    throw new Error('unexpected OpenAI call')
  })

  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = buildSyntheticTabularWorkbookBuffer(3000)
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 1,
    buffer,
    originalFileName: 'synthetic-3000.xlsx',
    env,
  })
  await drainWorker(store, env)
  const job = await getExcelAiConvertJobForUser(created.jobId, { userId: 1, gaId: 1 })
  assert.equal(job?.status, 'completed')
  assert.equal(job?.convertedRows, 3000)
  assert.ok(job?.result?.fileBase64?.length > 0)
  assert.equal(aiCalls, 0)
  const chunkKinds = store.__getChunks(created.jobId).map((c) => c.kind)
  assert.ok(chunkKinds.every((kind) => kind === 'tabular_rows'))
  assert.equal(chunkKinds.length, Math.ceil(3000 / TABULAR_CHUNK_ROWS))
})

test('synthetic unstructured memo bulk job assembles rows with mocked OpenAI', async (t) => {
  installSyntheticUnstructuredOpenAiMock(t)
  const env = bulkJobTestEnv()
  const store = createExcelAiConvertMemoryJobStore()
  __setExcelAiConvertJobStoreForTests(store)
  const buffer = buildSyntheticUnstructuredMemoWorkbookBuffer(120)
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 1,
    buffer,
    originalFileName: 'synthetic-memo-120.xlsx',
    env,
  })
  await drainWorker(store, env)
  const job = await getExcelAiConvertJobForUser(created.jobId, { userId: 1, gaId: 1 })
  assert.equal(job?.status, 'completed')
  assert.ok(job?.convertedRows > 0)
  assert.ok(job?.result?.fileBase64?.length > 0)
  const kinds = new Set(store.__getChunks(created.jobId).map((c) => c.kind))
  assert.ok(kinds.has('unstructured_batch'))
})

test('notifyExcelAiConvertJobFinishedIfNeeded inserts notification once', async () => {
  const jobId = 'job-notify-completed'
  const { pool, queries, getInsertCount } = createMockNotificationPool(true)
  await notifyExcelAiConvertJobFinishedIfNeeded(pool, {
    job_id: jobId,
    user_id: '42',
    ga_id: 9,
    status: 'completed',
    notification_sent_at: null,
  })
  assert.equal(getInsertCount(), 1)
  const insert = queries.find((q) => q.sql.includes('INSERT INTO notifications'))
  assert.ok(insert)
  assert.equal(insert.params?.[2], USER_NOTIFICATION_TYPES.EXCEL_AI_CONVERT_DONE)
  assert.equal(insert.params?.[3], `excel-ai-convert:${jobId}`)
  assert.match(String(insert.params?.[4]), /완료되었습니다/)
})

test('notifyExcelAiConvertJobFinishedIfNeeded uses partial failure message', async () => {
  const { pool, getInsertCount, queries } = createMockNotificationPool(true)
  await notifyExcelAiConvertJobFinishedIfNeeded(pool, {
    job_id: 'job-partial',
    user_id: '1',
    ga_id: 2,
    status: 'partial_failed',
    notification_sent_at: null,
  })
  assert.equal(getInsertCount(), 1)
  const insert = queries.find((q) => q.sql.includes('INSERT INTO notifications'))
  assert.match(String(insert?.params?.[4]), /일부 구간에서 실패/)
})

test('notifyExcelAiConvertJobFinishedIfNeeded is idempotent', async () => {
  const baseJob = {
    job_id: 'job-idempotent',
    user_id: '1',
    ga_id: 2,
    status: 'completed',
  }
  const alreadySent = createMockNotificationPool(true)
  await notifyExcelAiConvertJobFinishedIfNeeded(alreadySent.pool, {
    ...baseJob,
    notification_sent_at: new Date().toISOString(),
  })
  assert.equal(alreadySent.getInsertCount(), 0)
  assert.equal(alreadySent.queries.length, 0)

  const lostRace = createMockNotificationPool(false)
  await notifyExcelAiConvertJobFinishedIfNeeded(lostRace.pool, {
    ...baseJob,
    notification_sent_at: null,
  })
  assert.equal(lostRace.getInsertCount(), 0)
  assert.ok(lostRace.queries.some((q) => q.sql.includes('UPDATE excel_ai_convert_jobs')))
  assert.equal(
    lostRace.queries.filter((q) => q.sql.includes('INSERT INTO notifications')).length,
    0,
  )
})

test('over 400 unstructured rows processes without split-file error', async () => {
  const matrix = Array.from({ length: 410 }, (_, i) => [`-이름: 테스트${i}\n휴대폰: 010-1111-${String(i).padStart(4, '0')}`])
  let batches = 0
  await extractUnstructuredSheets(
    [{ sheetName: '메모', matrix }],
    async () => {
      batches += 1
      return { outputText: JSON.stringify({ rows: [] }) }
    },
    { maxRows: 5000, concurrency: 2 },
  )
  assert.ok(batches > 0)
})

test('asynchronous conversion warns about the other customer table', async () => {
  const { planExcelAiConvertJobChunks } = await import('./excelAiConvertJobPlanning.js')
  const book = XLSX.read(tabularXlsx([['테스트', '01011112222', ''], ['샘플', '01022223333', '']]), { type: 'buffer' })
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['고객명', '핸드폰', '주민번호'], ['다른고객', '01033334444', ''],
  ]), '별도명단')
  const plan = planExcelAiConvertJobChunks(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), { originalFileName: 'two.xlsx' })
  assert.ok(plan.jobMeta.warnings.some((message) => message.includes('다음 시트는 변환하지 않았습니다')))
})
