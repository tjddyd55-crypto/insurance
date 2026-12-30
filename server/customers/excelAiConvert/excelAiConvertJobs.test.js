import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { test, beforeEach, afterEach } from 'node:test'
import * as XLSX from 'xlsx'

import {
  createExcelAiConvertJob,
  getExcelAiConvertJobForUser,
  runExcelAiConvertJobCleanup,
  FINISHED_JOB_TTL_MS,
  STALE_RUNNING_JOB_MS,
  MAX_STORED_JOBS,
  __getExcelAiConvertJobRaw,
  __resetExcelAiConvertJobsForTests,
  __setExcelAiConvertRunnerForTests,
} from './excelAiConvertJobs.js'

const savedEnv = { ...process.env }

beforeEach(() => {
  __resetExcelAiConvertJobsForTests()
  process.env.OPENAI_ENABLED = 'true'
  process.env.OPENAI_API_KEY = 'test-key'
  process.env.OPENAI_MODEL = 'test-model'
  process.env.OPENAI_ALLOW_PRODUCTION = 'true'
})

afterEach(() => {
  __resetExcelAiConvertJobsForTests()
  __setExcelAiConvertRunnerForTests(null)
  Object.assign(process.env, savedEnv)
})

function tinyXlsxBuffer() {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['고객명', '핸드폰'], ['홍길동', '01012345678']]), '고객목록')
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' })
}

function stubResult(overrides = {}) {
  return {
    fileName: 'test_AI정리.xlsx',
    fileBase64: Buffer.from('x').toString('base64'),
    summary: {
      mode: 'tabular',
      sheetName: '고객목록',
      totalSourceRows: 1,
      convertedRows: 1,
      skippedRows: 0,
      mappedColumns: [],
      unmappedColumns: [],
      warnings: [],
    },
    previewRows: [],
    ...overrides,
  }
}

test('job completes with result including fileBase64', async () => {
  __setExcelAiConvertRunnerForTests(async () => stubResult())

  const buffer = tinyXlsxBuffer()
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 10,
    buffer,
    originalFileName: 'test.xlsx',
  })
  assert.equal(created.status, 'running')

  await new Promise((r) => setTimeout(r, 30))
  const job = await getExcelAiConvertJobForUser(created.jobId, { userId: 1, gaId: 10 })
  assert.ok(job)
  assert.equal(job.status, 'completed')
  assert.ok(job.result?.fileBase64)
})

test('cross-user and cross-GA access returns null (404 at route)', async () => {
  __setExcelAiConvertRunnerForTests(async () => stubResult({ fileName: 'a.xlsx' }))
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 10,
    buffer: tinyXlsxBuffer(),
    originalFileName: 'test.xlsx',
  })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(await getExcelAiConvertJobForUser(created.jobId, { userId: 2, gaId: 10 }), null)
  assert.equal(await getExcelAiConvertJobForUser(created.jobId, { userId: 1, gaId: 11 }), null)
})

test('global stored job cap rejects when all slots are running', async () => {
  __setExcelAiConvertRunnerForTests(() => new Promise(() => {}))
  const buffer = tinyXlsxBuffer()
  for (let u = 1; u <= MAX_STORED_JOBS; u += 1) {
    await createExcelAiConvertJob({ userId: u, gaId: 1, buffer, originalFileName: `cap-${u}.xlsx` })
  }
  await assert.rejects(
    () =>
      createExcelAiConvertJob({
        userId: MAX_STORED_JOBS + 1,
        gaId: 1,
        buffer,
        originalFileName: 'overflow.xlsx',
      }),
    (err) => err.code === 'TOO_MANY_JOBS' && err.status === 429,
  )
})

test('global stored job cap evicts oldest finished job before accepting new work', async () => {
  __setExcelAiConvertRunnerForTests(() => new Promise(() => {}))
  const buffer = tinyXlsxBuffer()
  for (let u = 1; u < MAX_STORED_JOBS; u += 1) {
    await createExcelAiConvertJob({ userId: u, gaId: 1, buffer, originalFileName: `run-${u}.xlsx` })
  }
  __setExcelAiConvertRunnerForTests(async () => stubResult({ fileName: 'done.xlsx' }))
  const finished = await createExcelAiConvertJob({
    userId: 9000,
    gaId: 1,
    buffer,
    originalFileName: 'finish.xlsx',
  })
  await new Promise((r) => setTimeout(r, 40))
  const doneRaw = __getExcelAiConvertJobRaw(finished.jobId)
  assert.equal(doneRaw?.status, 'completed')

  __setExcelAiConvertRunnerForTests(() => new Promise(() => {}))
  const accepted = await createExcelAiConvertJob({
    userId: 9001,
    gaId: 1,
    buffer,
    originalFileName: 'after-evict.xlsx',
  })
  assert.ok(accepted.jobId)
  assert.equal(__getExcelAiConvertJobRaw(finished.jobId), undefined)
})

test('per-user running job limit returns 429', async () => {
  __setExcelAiConvertRunnerForTests(() => new Promise(() => {}))
  const buffer = tinyXlsxBuffer()
  await createExcelAiConvertJob({ userId: 5, gaId: 1, buffer, originalFileName: 'a.xlsx' })
  await createExcelAiConvertJob({ userId: 5, gaId: 1, buffer, originalFileName: 'b.xlsx' })
  await assert.rejects(
    () => createExcelAiConvertJob({ userId: 5, gaId: 1, buffer, originalFileName: 'c.xlsx' }),
    (err) => err.code === 'TOO_MANY_RUNNING_JOBS' && err.status === 429,
  )
})

test('TTL cleanup removes finished jobs', async () => {
  __setExcelAiConvertRunnerForTests(async () => stubResult({ fileName: 'a.xlsx' }))
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 1,
    buffer: tinyXlsxBuffer(),
    originalFileName: 'test.xlsx',
  })
  await new Promise((r) => setTimeout(r, 25))
  const raw = __getExcelAiConvertJobRaw(created.jobId)
  assert.ok(raw)
  raw.finishedAt = Date.now() - FINISHED_JOB_TTL_MS - 1000
  runExcelAiConvertJobCleanup()
  assert.equal(__getExcelAiConvertJobRaw(created.jobId), undefined)
})

test('stale running job stays failed when runner completes later', async () => {
  /** @type {(() => void) | null} */
  let release = null
  __setExcelAiConvertRunnerForTests(
    () =>
      new Promise((resolve) => {
        release = () => resolve(stubResult({ fileName: 'late.xlsx' }))
      }),
  )
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 1,
    buffer: tinyXlsxBuffer(),
    originalFileName: 'test.xlsx',
  })
  const raw = __getExcelAiConvertJobRaw(created.jobId)
  assert.ok(raw)
  raw.createdAt = Date.now() - STALE_RUNNING_JOB_MS - 1000
  runExcelAiConvertJobCleanup()
  assert.equal(raw.status, 'failed')
  release?.()
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(raw.status, 'failed')
})

test('failed job stores mapped error', async () => {
  __setExcelAiConvertRunnerForTests(async () => {
    throw Object.assign(new Error('OPENAI_TIMEOUT'), { code: 'OPENAI_TIMEOUT', status: 504 })
  })
  const created = await createExcelAiConvertJob({
    userId: 1,
    gaId: 1,
    buffer: tinyXlsxBuffer(),
    originalFileName: 'test.xlsx',
  })
  await new Promise((r) => setTimeout(r, 30))
  const job = await getExcelAiConvertJobForUser(created.jobId, { userId: 1, gaId: 1 })
  assert.equal(job?.status, 'failed')
  assert.equal(job?.error?.status, 504)
})

test('registered job routes return 202 and isolate GET by user/GA', async (t) => {
  let express
  try {
    express = (await import('express')).default
  } catch {
    t.skip('express not available')
    return
  }
  const { registerExcelAiConvertApi } = await import('./registerExcelAiConvertApi.js')

  __setExcelAiConvertRunnerForTests(() => new Promise(() => {}))

  /** @type {{ id: number, role: string, customerAccess: string, gaId: number }} */
  let sessionUser = { id: 42, role: 'GA_USER', customerAccess: 'own', gaId: 7 }

  const app = express()
  const router = express.Router()
  registerExcelAiConvertApi(router, {
    requireAuth: (req, _res, next) => {
      req.user = sessionUser
      next()
    },
    requireInsuranceFormUserId: (req) => req.user?.id ?? null,
    parseGaId: (raw) => {
      const n = Number(raw)
      return Number.isFinite(n) && n > 0 ? n : null
    },
  })
  app.use(router)

  const server = http.createServer(app)
  server.listen(0)
  await once(server, 'listening')
  const { port } = /** @type {import('net').AddressInfo} */ (server.address())

  try {
    const buffer = tinyXlsxBuffer()
    const form = new FormData()
    form.append(
      'file',
      new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      'isol.xlsx',
    )

    const postRes = await fetch(`http://127.0.0.1:${port}/customers/excel-ai-convert/jobs`, {
      method: 'POST',
      body: form,
    })
    assert.equal(postRes.status, 202)
    const created = await postRes.json()
    assert.ok(created.jobId)

    sessionUser = { id: 99, role: 'GA_USER', customerAccess: 'own', gaId: 7 }
    const wrongUser = await fetch(
      `http://127.0.0.1:${port}/customers/excel-ai-convert/jobs/${created.jobId}`,
    )
    assert.equal(wrongUser.status, 404)

    sessionUser = { id: 42, role: 'GA_USER', customerAccess: 'own', gaId: 8 }
    const wrongGa = await fetch(
      `http://127.0.0.1:${port}/customers/excel-ai-convert/jobs/${created.jobId}`,
    )
    assert.equal(wrongGa.status, 404)

    sessionUser = { id: 42, role: 'GA_USER', customerAccess: 'own', gaId: 7 }
    const ok = await fetch(
      `http://127.0.0.1:${port}/customers/excel-ai-convert/jobs/${created.jobId}`,
    )
    assert.equal(ok.status, 200)
  } finally {
    server.close()
  }
})