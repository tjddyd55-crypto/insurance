import crypto from 'node:crypto'

import {
  convertCustomerExcelWithAi,
  loadCustomerExcelConvertContext,
  planExcelAiConvertTotalBatches,
} from './convertService.js'
import { mapExcelAiConvertHttpError } from './excelAiConvertHttpError.js'
import { createExcelAiConvertPgJobStore } from './excelAiConvertPgJobStore.js'
import { createExcelAiConvertMemoryJobStore } from './excelAiConvertMemoryJobStore.js'
import { notifyExcelAiConvertJobFinishedIfNeeded } from './excelAiConvertNotifications.js'
import { runExcelAiConvertWorkerTick, startExcelAiConvertWorker } from './excelAiConvertWorker.js'
import {
  FINISHED_JOB_TTL_MS,
  MAX_RUNNING_JOBS_PER_USER,
  MAX_STORED_JOBS,
} from './excelAiConvertJobLimits.js'

export {
  MAX_STORED_JOBS,
  MAX_RUNNING_JOBS_PER_USER,
  FINISHED_JOB_TTL_MS,
} from './excelAiConvertJobLimits.js'
/** @deprecated use FINISHED_JOB_TTL_MS */
export const STALE_RUNNING_JOB_MS = 30 * 60 * 1000

/** @type {import('./excelAiConvertMemoryJobStore.js').ReturnType<typeof createExcelAiConvertMemoryJobStore> | ReturnType<typeof createExcelAiConvertPgJobStore> | null} */
let chunkJobStore = null
let useLegacyMonolithJobs = true

/** @type {Map<string, object>} */
const legacyJobs = new Map()
let legacyCleanupTimer = null
let convertRunner = convertCustomerExcelWithAi

/** @internal tests only */
export function __setExcelAiConvertRunnerForTests(fn) {
  convertRunner = fn ?? convertCustomerExcelWithAi
}

/** @internal tests only */
export function __setExcelAiConvertJobStoreForTests(store) {
  chunkJobStore = store
  useLegacyMonolithJobs = !store
}

/**
 * @param {{ pool?: import('pg').Pool, startWorker?: boolean }} options
 */
export function configureExcelAiConvertJobs(options = {}) {
  const { pool, startWorker = true } = options
  if (!pool) {
    return
  }
  chunkJobStore = createExcelAiConvertPgJobStore(pool, {
    onJobFinished: async (job) => notifyExcelAiConvertJobFinishedIfNeeded(pool, job),
  })
  useLegacyMonolithJobs = false
  if (startWorker) {
    startExcelAiConvertWorker(pool, { store: chunkJobStore })
  }
}

function touchLegacyJob(job) {
  job.updatedAt = Date.now()
}

function countLegacyRunningJobsForUser(userId) {
  let count = 0
  for (const job of legacyJobs.values()) {
    if (job.userId === userId && job.status === 'running') {
      count += 1
    }
  }
  return count
}

function evictLegacyFinishedJobsForCapacity() {
  const finished = [...legacyJobs.entries()]
    .filter(([, j]) => j.status !== 'running')
    .sort((a, b) => (a[1].finishedAt ?? a[1].updatedAt) - (b[1].finishedAt ?? b[1].updatedAt))
  while (legacyJobs.size >= MAX_STORED_JOBS && finished.length > 0) {
    const [jobId] = finished.shift()
    legacyJobs.delete(jobId)
  }
}

export function runExcelAiConvertJobCleanup(now = Date.now()) {
  if (chunkJobStore?.purgeExpired) {
    void chunkJobStore.purgeExpired(now)
    return
  }
  for (const [jobId, job] of legacyJobs.entries()) {
    if (job.status === 'running' && now - job.createdAt > STALE_RUNNING_JOB_MS) {
      job.status = 'failed'
      job.stage = 'failed'
      job.finishedAt = now
      job.error = {
        status: 504,
        message: 'AI 변환 작업이 시간 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.',
      }
      delete job.fileBuffer
      touchLegacyJob(job)
      continue
    }
    if (job.status !== 'running' && job.finishedAt != null && now - job.finishedAt > FINISHED_JOB_TTL_MS) {
      legacyJobs.delete(jobId)
    }
  }
}

function ensureLegacyCleanupInterval() {
  if (legacyCleanupTimer != null) {
    return
  }
  legacyCleanupTimer = setInterval(() => runExcelAiConvertJobCleanup(), 60_000)
  if (typeof legacyCleanupTimer.unref === 'function') {
    legacyCleanupTimer.unref()
  }
}

function createLegacyJob(params) {
  ensureLegacyCleanupInterval()
  runExcelAiConvertJobCleanup()
  evictLegacyFinishedJobsForCapacity()

  if (legacyJobs.size >= MAX_STORED_JOBS) {
    throw Object.assign(new Error('TOO_MANY_JOBS'), {
      code: 'TOO_MANY_JOBS',
      status: 429,
      message: '현재 AI 변환 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    })
  }
  if (countLegacyRunningJobsForUser(params.userId) >= MAX_RUNNING_JOBS_PER_USER) {
    throw Object.assign(new Error('TOO_MANY_RUNNING_JOBS'), {
      code: 'TOO_MANY_RUNNING_JOBS',
      status: 429,
      message: '이미 진행 중인 AI 변환 작업이 있습니다. 완료된 뒤 다시 시도해 주세요.',
    })
  }

  const ctx = loadCustomerExcelConvertContext(params.buffer, {
    originalFileName: params.originalFileName,
    mimeType: params.mimeType,
    env: params.env,
    requireOpenAi: true,
  })
  const totalBatches = planExcelAiConvertTotalBatches(ctx)
  const jobId = crypto.randomUUID()
  const now = Date.now()
  const job = {
    jobId,
    userId: params.userId,
    gaId: params.gaId,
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
    fileBuffer: params.buffer,
    originalFileName: params.originalFileName,
    mimeType: params.mimeType,
  }
  legacyJobs.set(jobId, job)
  void runLegacyExcelAiConvertJob(jobId, params.env ?? process.env).catch((error) => {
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

async function runLegacyExcelAiConvertJob(jobId, env) {
  const job = legacyJobs.get(jobId)
  if (!job || job.status !== 'running') {
    return
  }
  try {
    const result = await convertRunner(job.fileBuffer, {
      originalFileName: job.originalFileName,
      mimeType: job.mimeType,
      env,
      onProgress: (progress) => {
        const current = legacyJobs.get(jobId)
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
        touchLegacyJob(current)
      },
    })
    const current = legacyJobs.get(jobId)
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
    touchLegacyJob(current)
  } catch (error) {
    const current = legacyJobs.get(jobId)
    if (!current || current.status !== 'running') {
      return
    }
    const mapped = mapExcelAiConvertHttpError(error)
    current.status = 'failed'
    current.stage = 'failed'
    current.error = { message: mapped.message, status: mapped.status }
    current.finishedAt = Date.now()
    delete current.fileBuffer
    touchLegacyJob(current)
  }
}

export async function createExcelAiConvertJob(params) {
  if (chunkJobStore) {
    const created = await chunkJobStore.createJob(params)
    void runExcelAiConvertWorkerTick(chunkJobStore, params.env ?? process.env)
    return created
  }
  return createLegacyJob(params)
}

export async function getExcelAiConvertJobForUser(jobId, access) {
  runExcelAiConvertJobCleanup()
  if (chunkJobStore) {
    return chunkJobStore.getJobForUser(jobId, access)
  }
  const job = legacyJobs.get(jobId)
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

export async function getCurrentExcelAiConvertJobForUser(access) {
  runExcelAiConvertJobCleanup()
  if (chunkJobStore) {
    return chunkJobStore.getCurrentJobForUser(access)
  }
  let latest = null
  for (const job of legacyJobs.values()) {
    if (job.userId !== access.userId || job.gaId !== access.gaId) {
      continue
    }
    if (!latest || job.createdAt > latest.createdAt) {
      latest = job
    }
  }
  if (!latest) {
    return null
  }
  return getExcelAiConvertJobForUser(latest.jobId, access)
}

export async function dismissExcelAiConvertJob(jobId, access) {
  if (chunkJobStore) {
    return chunkJobStore.dismissJob(jobId, access)
  }
  return false
}

export async function retryFailedExcelAiConvertJob(jobId, access) {
  if (!chunkJobStore) {
    throw Object.assign(new Error('NOT_AVAILABLE'), {
      code: 'NOT_AVAILABLE',
      status: 501,
      message: '이 환경에서는 실패 구간 재시도를 지원하지 않습니다.',
    })
  }
  const updated = await chunkJobStore.retryFailedChunks(jobId, access)
  if (updated) {
    void runExcelAiConvertWorkerTick(chunkJobStore)
  }
  return updated
}

/** @internal test helper */
export function __resetExcelAiConvertJobsForTests() {
  legacyJobs.clear()
  chunkJobStore = null
  useLegacyMonolithJobs = true
  if (legacyCleanupTimer) {
    clearInterval(legacyCleanupTimer)
    legacyCleanupTimer = null
  }
}

/** @internal test helper */
export function __getExcelAiConvertJobRaw(jobId) {
  if (chunkJobStore?.__getRaw) {
    return chunkJobStore.__getRaw(jobId)
  }
  return legacyJobs.get(jobId)
}