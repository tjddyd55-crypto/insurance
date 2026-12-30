import crypto from 'node:crypto'

import {
  convertCustomerExcelWithAi,
  loadCustomerExcelConvertContext,
  planExcelAiConvertTotalBatches,
} from './convertService.js'
import { mapExcelAiConvertHttpError } from './excelAiConvertHttpError.js'

export const MAX_STORED_JOBS = 50
export const MAX_RUNNING_JOBS_PER_USER = 2
export const FINISHED_JOB_TTL_MS = 18 * 60 * 1000
export const STALE_RUNNING_JOB_MS = 30 * 60 * 1000

/**
 * @typedef {'running'|'completed'|'failed'} ExcelAiConvertJobStatus
 */

/**
 * @typedef {object} ExcelAiConvertJobRecord
 * @property {string} jobId
 * @property {number} userId
 * @property {number} gaId
 * @property {ExcelAiConvertJobStatus} status
 * @property {string} stage
 * @property {number} totalBatches
 * @property {number} completedBatches
 * @property {number} convertedRows
 * @property {number} createdAt
 * @property {number} updatedAt
 * @property {number|null} finishedAt
 * @property {object|null} result
 * @property {{ message: string, status: number }|null} error
 */

/** @type {Map<string, ExcelAiConvertJobRecord & { fileBuffer?: Buffer, originalFileName?: string, mimeType?: string }>} */
const jobs = new Map()

let cleanupTimer = null
let convertRunner = convertCustomerExcelWithAi

/** @internal tests only */
export function __setExcelAiConvertRunnerForTests(fn) {
  convertRunner = fn ?? convertCustomerExcelWithAi
}

function touchJob(job) {
  job.updatedAt = Date.now()
}

function countRunningJobsForUser(userId) {
  let count = 0
  for (const job of jobs.values()) {
    if (job.userId === userId && job.status === 'running') {
      count += 1
    }
  }
  return count
}

function evictFinishedJobsForCapacity() {
  const finished = [...jobs.entries()]
    .filter(([, j]) => j.status !== 'running')
    .sort((a, b) => (a[1].finishedAt ?? a[1].updatedAt) - (b[1].finishedAt ?? b[1].updatedAt))
  while (jobs.size >= MAX_STORED_JOBS && finished.length > 0) {
    const [jobId] = finished.shift()
    jobs.delete(jobId)
  }
}

export function runExcelAiConvertJobCleanup(now = Date.now()) {
  for (const [jobId, job] of jobs.entries()) {
    if (job.status === 'running' && now - job.createdAt > STALE_RUNNING_JOB_MS) {
      job.status = 'failed'
      job.stage = 'failed'
      job.finishedAt = now
      job.error = {
        status: 504,
        message: 'AI 변환 작업이 시간 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.',
      }
      delete job.fileBuffer
      touchJob(job)
      continue
    }
    if (job.status !== 'running' && job.finishedAt != null && now - job.finishedAt > FINISHED_JOB_TTL_MS) {
      jobs.delete(jobId)
    }
  }
}

function ensureCleanupInterval() {
  if (cleanupTimer != null) {
    return
  }
  cleanupTimer = setInterval(() => runExcelAiConvertJobCleanup(), 60_000)
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref()
  }
}

/**
 * @param {object} params
 * @param {number} params.userId
 * @param {number} params.gaId
 * @param {Buffer} params.buffer
 * @param {string} params.originalFileName
 * @param {string} [params.mimeType]
 * @param {typeof process.env} [params.env]
 */
export function createExcelAiConvertJob({ userId, gaId, buffer, originalFileName, mimeType, env = process.env }) {
  ensureCleanupInterval()
  runExcelAiConvertJobCleanup()
  evictFinishedJobsForCapacity()

  if (jobs.size >= MAX_STORED_JOBS) {
    const err = Object.assign(new Error('TOO_MANY_JOBS'), {
      code: 'TOO_MANY_JOBS',
      status: 429,
      message: '현재 AI 변환 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    })
    throw err
  }

  if (countRunningJobsForUser(userId) >= MAX_RUNNING_JOBS_PER_USER) {
    const err = Object.assign(new Error('TOO_MANY_RUNNING_JOBS'), {
      code: 'TOO_MANY_RUNNING_JOBS',
      status: 429,
      message: '이미 진행 중인 AI 변환 작업이 있습니다. 완료된 뒤 다시 시도해 주세요.',
    })
    throw err
  }

  const ctx = loadCustomerExcelConvertContext(buffer, {
    originalFileName,
    mimeType,
    env,
    requireOpenAi: true,
  })
  const totalBatches = planExcelAiConvertTotalBatches(ctx)
  const jobId = crypto.randomUUID()
  const now = Date.now()
  /** @type {ExcelAiConvertJobRecord & { fileBuffer: Buffer, originalFileName: string, mimeType?: string }} */
  const job = {
    jobId,
    userId,
    gaId,
    status: 'running',
    stage: totalBatches > 0 ? 'ai' : 'processing',
    totalBatches,
    completedBatches: 0,
    convertedRows: 0,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
    result: null,
    error: null,
    fileBuffer: buffer,
    originalFileName,
    mimeType,
  }
  jobs.set(jobId, job)

  void runExcelAiConvertJob(jobId, env).catch((error) => {
    console.error('[excel-ai-convert] job_runner_uncaught', {
      jobId,
      code: error?.code,
      message: error instanceof Error ? error.message : 'unknown',
    })
  })

  return {
    jobId,
    status: 'running',
    totalBatches,
    completedBatches: 0,
  }
}

/**
 * @param {string} jobId
 * @param {typeof process.env} env
 */
async function runExcelAiConvertJob(jobId, env) {
  const job = jobs.get(jobId)
  if (!job || job.status !== 'running') {
    return
  }
  try {
    const result = await convertRunner(job.fileBuffer, {
      originalFileName: job.originalFileName,
      mimeType: job.mimeType,
      env,
      onProgress: (progress) => {
        const current = jobs.get(jobId)
        if (!current || current.status !== 'running') {
          return
        }
        if (progress?.stage) {
          current.stage = String(progress.stage)
        }
        if (Number.isFinite(progress?.totalBatches)) {
          current.totalBatches = progress.totalBatches
        }
        if (Number.isFinite(progress?.completedBatches)) {
          current.completedBatches = progress.completedBatches
        }
        if (Number.isFinite(progress?.convertedRows)) {
          current.convertedRows = progress.convertedRows
        }
        touchJob(current)
      },
    })
    const current = jobs.get(jobId)
    if (!current || current.status !== 'running') {
      return
    }
    current.status = 'completed'
    current.stage = 'completed'
    current.result = result
    current.completedBatches = current.totalBatches || current.completedBatches
    current.convertedRows = result.summary?.convertedRows ?? current.convertedRows
    current.finishedAt = Date.now()
    delete current.fileBuffer
    touchJob(current)
    console.log(
      `[excel-ai-convert] job_completed jobId=${jobId} convertedRows=${result.summary?.convertedRows ?? 0}`,
    )
  } catch (error) {
    const current = jobs.get(jobId)
    if (!current || current.status !== 'running') {
      return
    }
    const mapped = mapExcelAiConvertHttpError(error)
    current.status = 'failed'
    current.stage = 'failed'
    current.error = { message: mapped.message, status: mapped.status }
    current.finishedAt = Date.now()
    delete current.fileBuffer
    touchJob(current)
    console.error('[excel-ai-convert] job_failed', {
      jobId,
      code: error?.code,
      status: mapped.status,
    })
  }
}

/**
 * @param {string} jobId
 * @param {{ userId: number, gaId: number }} access
 */
export function getExcelAiConvertJobForUser(jobId, access) {
  runExcelAiConvertJobCleanup()
  const job = jobs.get(jobId)
  if (!job || job.userId !== access.userId || job.gaId !== access.gaId) {
    return null
  }
  return {
    jobId: job.jobId,
    status: job.status,
    stage: job.stage,
    totalBatches: job.totalBatches,
    completedBatches: job.completedBatches,
    convertedRows: job.convertedRows,
    result: job.result ?? undefined,
    error: job.error ?? undefined,
  }
}

/** @internal test helper */
export function __resetExcelAiConvertJobsForTests() {
  jobs.clear()
  if (cleanupTimer) {
    clearInterval(cleanupTimer)
    cleanupTimer = null
  }
}

/** @internal test helper */
export function __getExcelAiConvertJobRaw(jobId) {
  return jobs.get(jobId)
}