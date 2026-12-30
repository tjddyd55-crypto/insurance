import crypto from 'node:crypto'
import os from 'node:os'

import { planExcelAiConvertJobChunks } from './excelAiConvertJobPlanning.js'
import { runExcelAiConvertChunk, mapChunkError } from './excelAiConvertChunkRunner.js'
import { assembleExcelAiConvertJobResult } from './excelAiConvertAssemble.js'
import {
  CHUNK_LEASE_MS,
  CHUNK_MAX_ATTEMPTS,
  FINISHED_JOB_TTL_MS,
  MAX_RUNNING_JOBS_PER_USER,
  MAX_STORED_JOBS,
  resolveExcelAiConvertJobMaxMs,
} from './excelAiConvertJobLimits.js'

function nowMs() {
  return Date.now()
}

/**
 * In-memory job store with chunk + lease semantics (unit tests).
 */
export function createExcelAiConvertMemoryJobStore(options = {}) {
  const instanceId = options.instanceId ?? `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`
  /** @type {Map<string, object>} */
  const jobs = new Map()
  /** @type {Map<string, Map<number, object>>} */
  const chunksByJob = new Map()

  function touchJob(job) {
    job.updated_at = new Date().toISOString()
  }

  function countActiveJobs() {
    let n = 0
    for (const job of jobs.values()) {
      if (job.status === 'queued' || job.status === 'running') {
        n += 1
      }
    }
    return n
  }

  function countRunningForUser(userId) {
    let n = 0
    for (const job of jobs.values()) {
      if (job.user_id === userId && (job.status === 'queued' || job.status === 'running')) {
        n += 1
      }
    }
    return n
  }

  function purgeExpired(now = nowMs()) {
    for (const [jobId, job] of jobs.entries()) {
      if (job.expires_at && new Date(job.expires_at).getTime() < now) {
        jobs.delete(jobId)
        chunksByJob.delete(jobId)
      }
    }
  }

  function getChunks(jobId) {
    return chunksByJob.get(jobId) ?? new Map()
  }

  function jobToPublic(job, includeResult = true) {
    const base = {
      jobId: job.job_id,
      status: job.status,
      stage: job.stage,
      totalBatches: job.total_chunks,
      totalChunks: job.total_chunks,
      completedBatches: job.completed_chunks,
      completedChunks: job.completed_chunks,
      failedChunks: job.failed_chunks,
      convertedRows: job.converted_rows,
    }
    if (!includeResult) {
      return base
    }
    if (job.status === 'completed' || job.status === 'partial_failed') {
      if (job.result_summary && job.result_file) {
        base.result = {
          fileName: job._publicFileName ?? 'converted.xlsx',
          fileBase64: Buffer.from(job.result_file).toString('base64'),
          summary: job.result_summary,
          previewRows: job._previewRows ?? [],
        }
      }
    }
    if (job.status === 'failed' || job.status === 'partial_failed') {
      if (job.error_message) {
        base.error = { message: job.error_message, status: job._errorStatus ?? 500 }
      }
    }
    return base
  }

  function failPendingTabularRowChunks(jobId, job) {
    const chunks = getChunks(jobId)
    let n = 0
    for (const chunk of chunks.values()) {
      if (chunk.kind === 'tabular_rows' && (chunk.status === 'pending' || chunk.status === 'running')) {
        chunk.status = 'failed'
        chunk.lease_owner = null
        chunk.lease_expires_at = null
        chunk.last_error_code = chunk.last_error_code ?? 'MAPPING_FAILED'
        n += 1
      }
    }
    if (n > 0) {
      job.failed_chunks += n
      touchJob(job)
    }
    return n
  }

  function markChunkFailedTerminal(job, chunk, lastErrorCode = 'CHUNK_EXHAUSTED') {
    if (chunk.status === 'failed') {
      return false
    }
    chunk.status = 'failed'
    chunk.lease_owner = null
    chunk.lease_expires_at = null
    chunk.last_error_code = chunk.last_error_code ?? lastErrorCode
    job.failed_chunks += 1
    job.error_message = job.error_message ?? '일부 변환 구간이 실패했습니다.'
    if (chunk.kind === 'tabular_mapping') {
      failPendingTabularRowChunks(job.job_id, job)
    }
    touchJob(job)
    return true
  }

  async function reconcileJobsAndChunks(env = process.env) {
    const jobMaxMs = resolveExcelAiConvertJobMaxMs(env)
    const now = nowMs()
    for (const [jobId, job] of jobs.entries()) {
      if (job.status !== 'running' && job.status !== 'queued') {
        continue
      }
      const createdMs =
        job._createdMs ?? (job.created_at ? new Date(job.created_at).getTime() : now)
      if (createdMs + jobMaxMs < now) {
        for (const chunk of getChunks(jobId).values()) {
          if (chunk.status === 'pending' || chunk.status === 'running') {
            markChunkFailedTerminal(job, chunk, 'JOB_TIME_LIMIT')
          }
        }
        await finalizeJobIfReady(jobId)
        continue
      }
      for (const chunk of getChunks(jobId).values()) {
        if (chunk.status !== 'running' || chunk.attempts < CHUNK_MAX_ATTEMPTS) {
          continue
        }
        const leaseExpired =
          chunk.lease_expires_at && new Date(chunk.lease_expires_at).getTime() < now
        if (leaseExpired) {
          markChunkFailedTerminal(job, chunk, 'CHUNK_EXHAUSTED')
          await finalizeJobIfReady(jobId)
        }
      }
    }
  }

  function hasPendingWork() {
    for (const [jobId, job] of jobs.entries()) {
      if (job.status !== 'running' && job.status !== 'queued') {
        continue
      }
      for (const chunk of getChunks(jobId).values()) {
        if (chunk.status === 'pending' || chunk.status === 'running') {
          return true
        }
      }
    }
    return false
  }

  async function finalizeJobIfReady(jobId) {
    const job = jobs.get(jobId)
    if (!job) {
      return
    }
    const chunks = [...getChunks(jobId).values()].sort((a, b) => a.chunk_index - b.chunk_index)
    const done = job.completed_chunks + job.failed_chunks
    if (done < job.total_chunks) {
      return
    }
    const failed = job.failed_chunks > 0
    if (job.total_chunks === 0) {
      const assembled = assembleExcelAiConvertJobResult(job, chunks)
      job.result_file = assembled.result_file
      job.result_summary = assembled.result_summary
      job._publicFileName = assembled.fileName
      job._previewRows = assembled.previewRows
      job.converted_rows = assembled.summary.convertedRows
      job.status = 'completed'
      job.stage = 'completed'
      job.error_message = null
      job.finished_at = new Date().toISOString()
      job.expires_at = new Date(nowMs() + FINISHED_JOB_TTL_MS).toISOString()
      touchJob(job)
      if (options.onJobFinished) {
        await options.onJobFinished(job)
      }
      return
    }
    if (job.completed_chunks === 0) {
      job.status = 'failed'
      job.stage = 'failed'
      job.error_message = job.error_message ?? '모든 변환 구간이 실패했습니다.'
      job.finished_at = new Date().toISOString()
      job.expires_at = new Date(nowMs() + FINISHED_JOB_TTL_MS).toISOString()
      touchJob(job)
      return
    }
    const assembled = assembleExcelAiConvertJobResult(job, chunks)
    job.result_file = assembled.result_file
    job.result_summary = assembled.result_summary
    job._publicFileName = assembled.fileName
    job._previewRows = assembled.previewRows
    job.converted_rows = assembled.summary.convertedRows
    job.status = failed ? 'partial_failed' : 'completed'
    job.stage = failed ? 'partial_failed' : 'completed'
    job.finished_at = new Date().toISOString()
    job.expires_at = new Date(nowMs() + FINISHED_JOB_TTL_MS).toISOString()
    if (failed) {
      job.error_message =
        job.error_message ??
        `${job.failed_chunks}개 구간 변환에 실패했습니다. 실패 구간만 재시도할 수 있습니다.`
      job._errorStatus = 502
    }
    touchJob(job)
    if (options.onJobFinished) {
      await options.onJobFinished(job)
    }
  }

  async function applyMappingToJobMeta(jobId, result_payload) {
    const job = jobs.get(jobId)
    if (!job || !result_payload?.columnMap) {
      return
    }
    job.job_meta = { ...(job.job_meta ?? {}), columnMap: result_payload.columnMap }
    const w = result_payload.warnings ?? []
    job.job_meta.warnings = [...(job.job_meta.warnings ?? []), ...w]
    touchJob(job)
  }

  return {
    instanceId,
    purgeExpired,
    reconcileJobsAndChunks,
    hasPendingWork,

    async createJob({ userId, gaId, buffer, originalFileName, mimeType, env = process.env }) {
      purgeExpired()
      if (countActiveJobs() >= MAX_STORED_JOBS) {
        throw Object.assign(new Error('TOO_MANY_JOBS'), {
          code: 'TOO_MANY_JOBS',
          status: 429,
          message: '현재 AI 변환 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
        })
      }
      if (countRunningForUser(userId) >= MAX_RUNNING_JOBS_PER_USER) {
        throw Object.assign(new Error('TOO_MANY_RUNNING_JOBS'), {
          code: 'TOO_MANY_RUNNING_JOBS',
          status: 429,
          message: '이미 진행 중인 AI 변환 작업이 있습니다. 완료된 뒤 다시 시도해 주세요.',
        })
      }

      const jobId = crypto.randomUUID()
      const created = new Date().toISOString()
      const job = {
        job_id: jobId,
        user_id: userId,
        ga_id: gaId,
        status: 'queued',
        stage: 'planning',
        mode: null,
        original_file_name: originalFileName,
        mime_type: mimeType,
        total_chunks: 0,
        completed_chunks: 0,
        failed_chunks: 0,
        converted_rows: 0,
        error_message: null,
        result_file: null,
        result_summary: null,
        job_meta: {},
        source_file: buffer,
        dismissed_at: null,
        notification_sent_at: null,
        created_at: created,
        updated_at: created,
        finished_at: null,
        expires_at: null,
        _createdMs: nowMs(),
      }
      jobs.set(jobId, job)
      chunksByJob.set(jobId, new Map())

      const planned = planExcelAiConvertJobChunks(buffer, { originalFileName, mimeType, env })
      job.mode = planned.mode
      job.job_meta = planned.jobMeta
      job.total_chunks = planned.totalChunks
      job.status = 'running'
      job.stage = planned.totalChunks > 0 ? 'ai' : 'processing'
      job.source_file = null
      for (const c of planned.chunks) {
        getChunks(jobId).set(c.chunkIndex, {
          job_id: jobId,
          chunk_index: c.chunkIndex,
          kind: c.kind,
          status: 'pending',
          input_payload: c.input_payload,
          result_payload: null,
          attempts: 0,
          last_error_code: null,
          lease_owner: null,
          lease_expires_at: null,
        })
      }
      touchJob(job)
      if (planned.totalChunks === 0) {
        await finalizeJobIfReady(jobId)
      }
      return jobToPublic(jobs.get(jobId), false)
    },

    getJobForUser(jobId, access) {
      purgeExpired()
      const job = jobs.get(jobId)
      if (!job || job.user_id !== access.userId || job.ga_id !== access.gaId) {
        return null
      }
      if (job.dismissed_at) {
        return null
      }
      return jobToPublic(job)
    },

    getCurrentJobForUser(access) {
      purgeExpired()
      let latest = null
      for (const job of jobs.values()) {
        if (job.user_id !== access.userId || job.ga_id !== access.gaId || job.dismissed_at) {
          continue
        }
        if (!latest || job.created_at > latest.created_at) {
          latest = job
        }
      }
      if (!latest) {
        return null
      }
      if (latest.status === 'queued' || latest.status === 'running') {
        return jobToPublic(latest)
      }
      if (
        (latest.status === 'completed' || latest.status === 'partial_failed') &&
        !latest.dismissed_at
      ) {
        return jobToPublic(latest)
      }
      return null
    },

    async dismissJob(jobId, access) {
      const job = jobs.get(jobId)
      if (!job || job.user_id !== access.userId || job.ga_id !== access.gaId) {
        return false
      }
      job.dismissed_at = new Date().toISOString()
      touchJob(job)
      return true
    },

    async retryFailedChunks(jobId, access) {
      const job = jobs.get(jobId)
      if (!job || job.user_id !== access.userId || job.ga_id !== access.gaId) {
        return null
      }
      if (job.status !== 'partial_failed') {
        throw Object.assign(new Error('INVALID_JOB_STATE'), {
          code: 'INVALID_JOB_STATE',
          status: 400,
          message: '부분 실패 상태의 작업만 재시도할 수 있습니다.',
        })
      }
      const chunks = getChunks(jobId)
      let reset = 0
      for (const chunk of chunks.values()) {
        if (chunk.status === 'failed' && chunk.input_payload) {
          chunk.status = 'pending'
          chunk.attempts = 0
          chunk.lease_owner = null
          chunk.lease_expires_at = null
          chunk.result_payload = null
          chunk.last_error_code = null
          reset += 1
        }
      }
      if (reset === 0) {
        return jobToPublic(job)
      }
      job.status = 'running'
      job.stage = 'ai'
      job.failed_chunks = 0
      job.error_message = null
      job.finished_at = null
      job.expires_at = null
      job._createdMs = nowMs()
      job.result_file = null
      job.result_summary = null
      touchJob(job)
      return jobToPublic(job)
    },

    mappingChunkReady(jobId, job) {
      const chunks = getChunks(jobId)
      const mapping = [...chunks.values()].find((c) => c.kind === 'tabular_mapping')
      if (!mapping) {
        return true
      }
      return mapping.status === 'completed' || job.job_meta?.columnMap
    },

    claimNextChunk() {
      const now = nowMs()
      for (const [jobId, job] of jobs.entries()) {
        if (job.status !== 'running' && job.status !== 'queued') {
          continue
        }
        const chunks = getChunks(jobId)
        for (const chunk of [...chunks.values()].sort((a, b) => a.chunk_index - b.chunk_index)) {
          if (chunk.kind !== 'tabular_mapping' && !this.mappingChunkReady(jobId, job)) {
            continue
          }
          const leaseExpired =
            chunk.status === 'running' &&
            chunk.lease_expires_at &&
            new Date(chunk.lease_expires_at).getTime() < now
          if (leaseExpired && chunk.attempts >= CHUNK_MAX_ATTEMPTS) {
            markChunkFailedTerminal(job, chunk, 'CHUNK_EXHAUSTED')
            void finalizeJobIfReady(jobId)
            continue
          }
          if (chunk.status === 'pending' || leaseExpired) {
            if (chunk.status === 'failed') {
              continue
            }
            if (chunk.attempts >= CHUNK_MAX_ATTEMPTS) {
              continue
            }
            chunk.status = 'running'
            chunk.lease_owner = instanceId
            chunk.lease_expires_at = new Date(now + CHUNK_LEASE_MS).toISOString()
            chunk.attempts += 1
            return { job, chunk }
          }
        }
      }
      return null
    },

    renewChunkLease(jobId, chunkIndex) {
      const chunk = getChunks(jobId).get(chunkIndex)
      if (!chunk || chunk.lease_owner !== instanceId) {
        return false
      }
      chunk.lease_expires_at = new Date(nowMs() + CHUNK_LEASE_MS).toISOString()
      return true
    },

    async completeChunk(jobId, chunkIndex, result_payload, env) {
      const job = jobs.get(jobId)
      const chunk = getChunks(jobId).get(chunkIndex)
      if (!job || !chunk) {
        return
      }
      if (chunk.status !== 'running' || chunk.lease_owner !== instanceId) {
        return
      }
      if (chunk.kind === 'tabular_mapping') {
        await applyMappingToJobMeta(jobId, result_payload)
      }
      chunk.status = 'completed'
      chunk.result_payload = result_payload
      chunk.input_payload = null
      chunk.lease_owner = null
      chunk.lease_expires_at = null
      job.completed_chunks += 1
      if (result_payload?.convertedRows != null) {
        job.converted_rows += result_payload.convertedRows
      } else if (result_payload?.basicRows?.length) {
        job.converted_rows += result_payload.basicRows.length
      }
      job.stage = 'ai'
      touchJob(job)
      await finalizeJobIfReady(jobId)
    },

    async failChunk(jobId, chunkIndex, errorInfo) {
      const job = jobs.get(jobId)
      const chunk = getChunks(jobId).get(chunkIndex)
      if (!job || !chunk) {
        return
      }
      if (chunk.status !== 'running' || chunk.lease_owner !== instanceId) {
        return
      }
      chunk.lease_owner = null
      chunk.lease_expires_at = null
      chunk.last_error_code = errorInfo.last_error_code
      if (chunk.attempts >= CHUNK_MAX_ATTEMPTS) {
        chunk.status = 'failed'
        job.failed_chunks += 1
        job.error_message = errorInfo.message
        job._errorStatus = errorInfo.status
        if (chunk.kind === 'tabular_mapping') {
          failPendingTabularRowChunks(jobId, job)
        }
      } else {
        chunk.status = 'pending'
      }
      touchJob(job)
      await finalizeJobIfReady(jobId)
    },

    async processOneChunk(env = process.env) {
      const claimed = this.claimNextChunk()
      if (!claimed) {
        return false
      }
      const { job, chunk } = claimed
      try {
        const result = await runExcelAiConvertChunk({
          kind: chunk.kind,
          input_payload: chunk.input_payload,
          jobMeta: job.job_meta ?? {},
          jobCreatedAt: job._createdMs ?? nowMs(),
          env,
        })
        await this.completeChunk(job.job_id, chunk.chunk_index, result.result_payload, env)
      } catch (error) {
        const mapped = mapChunkError(error)
        await this.failChunk(job.job_id, chunk.chunk_index, mapped)
      }
      return true
    },

    __reset() {
      jobs.clear()
      chunksByJob.clear()
    },

    __getRaw(jobId) {
      return jobs.get(jobId)
    },

    __getChunks(jobId) {
      return [...getChunks(jobId).values()]
    },
  }
}
