import crypto from 'node:crypto'
import os from 'node:os'

import { planExcelAiConvertJobChunks } from './excelAiConvertJobPlanning.js'
import { assembleExcelAiConvertJobResult } from './excelAiConvertAssemble.js'
import {
  CHUNK_LEASE_MS,
  CHUNK_MAX_ATTEMPTS,
  FINISHED_JOB_TTL_MS,
  MAX_RUNNING_JOBS_PER_USER,
  MAX_STORED_JOBS,
  resolveExcelAiConvertJobMaxMs,
} from './excelAiConvertJobLimits.js'

function rowToPublic(jobRow, includeResult = true) {
  const base = {
    jobId: jobRow.job_id,
    status: jobRow.status,
    stage: jobRow.stage,
    totalBatches: jobRow.total_chunks,
    totalChunks: jobRow.total_chunks,
    completedBatches: jobRow.completed_chunks,
    completedChunks: jobRow.completed_chunks,
    failedChunks: jobRow.failed_chunks,
    convertedRows: jobRow.converted_rows,
  }
  if (!includeResult) {
    return base
  }
  if (jobRow.status === 'completed' || jobRow.status === 'partial_failed') {
    if (jobRow.result_summary && jobRow.result_file) {
      base.result = {
        fileName: jobRow.job_meta?.assembledFileName ?? 'converted.xlsx',
        fileBase64: Buffer.from(jobRow.result_file).toString('base64'),
        summary: jobRow.result_summary,
        previewRows: jobRow.job_meta?.previewRows ?? [],
      }
    }
  }
  if ((jobRow.status === 'failed' || jobRow.status === 'partial_failed') && jobRow.error_message) {
    base.error = { message: jobRow.error_message, status: jobRow.job_meta?.errorStatus ?? 500 }
  }
  return base
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ instanceId?: string, onJobFinished?: (job: object) => Promise<void> }} options
 */
export function createExcelAiConvertPgJobStore(pool, options = {}) {
  const instanceId = options.instanceId ?? `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`

  async function purgeExpired() {
    await pool.query(
      `DELETE FROM excel_ai_convert_jobs
       WHERE expires_at IS NOT NULL AND expires_at < NOW()`,
    )
  }

  async function countActiveJobs() {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS c FROM excel_ai_convert_jobs WHERE status IN ('queued', 'running')`,
    )
    return rows[0]?.c ?? 0
  }

  async function countRunningForUser(userId) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS c FROM excel_ai_convert_jobs
       WHERE user_id = $1 AND status IN ('queued', 'running')`,
      [userId],
    )
    return rows[0]?.c ?? 0
  }

  async function failPendingTabularRowChunks(jobId) {
    const { rows } = await pool.query(
      `UPDATE excel_ai_convert_chunks SET
          status = 'failed',
          lease_owner = NULL,
          lease_expires_at = NULL,
          last_error_code = COALESCE(last_error_code, 'MAPPING_FAILED'),
          updated_at = NOW()
         WHERE job_id = $1
           AND kind = 'tabular_rows'
           AND status IN ('pending', 'running')
         RETURNING chunk_index`,
      [jobId],
    )
    if (rows.length > 0) {
      await pool.query(
        `UPDATE excel_ai_convert_jobs SET
          failed_chunks = failed_chunks + $2,
          updated_at = NOW()
         WHERE job_id = $1`,
        [jobId, rows.length],
      )
    }
    return rows.length
  }

  async function markChunkFailedTerminal(jobId, chunkIndex, lastErrorCode = 'CHUNK_EXHAUSTED') {
    const { rows } = await pool.query(
      `UPDATE excel_ai_convert_chunks SET
        status = 'failed',
        lease_owner = NULL,
        lease_expires_at = NULL,
        last_error_code = COALESCE(last_error_code, $3),
        updated_at = NOW()
       WHERE job_id = $1 AND chunk_index = $2 AND status <> 'failed'
       RETURNING kind`,
      [jobId, chunkIndex, lastErrorCode],
    )
    if (!rows[0]) {
      return false
    }
    await pool.query(
      `UPDATE excel_ai_convert_jobs SET
        failed_chunks = failed_chunks + 1,
        error_message = COALESCE(error_message, '일부 변환 구간이 실패했습니다.'),
        updated_at = NOW()
       WHERE job_id = $1`,
      [jobId],
    )
    if (rows[0].kind === 'tabular_mapping') {
      await failPendingTabularRowChunks(jobId)
    }
    return true
  }

  async function expireJobPastDeadline(jobId) {
    const { rows: chunkRows } = await pool.query(
      `SELECT chunk_index, status FROM excel_ai_convert_chunks
       WHERE job_id = $1 AND status IN ('pending', 'running')`,
      [jobId],
    )
    for (const c of chunkRows) {
      await markChunkFailedTerminal(jobId, c.chunk_index, 'JOB_TIME_LIMIT')
    }
    await finalizeJobIfReady(jobId)
  }

  async function reconcileJobsAndChunks(env = process.env) {
    const jobMaxMs = resolveExcelAiConvertJobMaxMs(env)
    const { rows: stuckChunks } = await pool.query(
      `SELECT job_id, chunk_index, kind FROM excel_ai_convert_chunks
       WHERE status = 'running'
         AND attempts >= $1
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at < NOW()`,
      [CHUNK_MAX_ATTEMPTS],
    )
    for (const row of stuckChunks) {
      const changed = await markChunkFailedTerminal(row.job_id, row.chunk_index, 'CHUNK_EXHAUSTED')
      if (changed) {
        await finalizeJobIfReady(row.job_id)
      }
    }

    // Repair a crash between committing the last chunk, updating counts and publishing the result.
    const { rows: settled } = await pool.query(
      `WITH tally AS (
         SELECT j.job_id, COUNT(*) FILTER (WHERE c.status = 'completed')::int AS completed,
           COUNT(*) FILTER (WHERE c.status = 'failed')::int AS failed
         FROM excel_ai_convert_jobs j LEFT JOIN excel_ai_convert_chunks c ON c.job_id = j.job_id
         WHERE j.status IN ('queued','running') AND j.updated_at < NOW() - INTERVAL '30 seconds'
         GROUP BY j.job_id, j.total_chunks
         HAVING COUNT(*) FILTER (WHERE c.status IN ('completed','failed')) = j.total_chunks
       )
       UPDATE excel_ai_convert_jobs j SET completed_chunks = t.completed, failed_chunks = t.failed,
         updated_at = NOW() FROM tally t WHERE j.job_id = t.job_id AND j.status IN ('queued','running')
         AND j.updated_at < NOW() - INTERVAL '30 seconds' RETURNING j.job_id`,
    )
    for (const row of settled) await finalizeJobIfReady(row.job_id)

    const { rows: overdueJobs } = await pool.query(
      `SELECT job_id FROM excel_ai_convert_jobs
       WHERE status IN ('queued', 'running')
         AND COALESCE((job_meta->>'retryStartedAt')::timestamptz, created_at) + ($1::bigint * INTERVAL '1 millisecond') < NOW()`,
      [jobMaxMs],
    )
    for (const row of overdueJobs) {
      await expireJobPastDeadline(row.job_id)
    }
  }

  async function hasPendingWork() {
    const { rows } = await pool.query(
      `SELECT 1
       FROM excel_ai_convert_chunks c
       JOIN excel_ai_convert_jobs j ON j.job_id = c.job_id
       WHERE j.status IN ('queued', 'running')
         AND c.status IN ('pending', 'running')
       LIMIT 1`,
    )
    return rows.length > 0
  }

  async function finalizeJobIfReady(jobId) {
    const { rows } = await pool.query(`SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1`, [jobId])
    const job = rows[0]
    if (!job) {
      return
    }
    const done = job.completed_chunks + job.failed_chunks
    if (done < job.total_chunks) {
      return
    }
    const { rows: chunkRows } = await pool.query(
      `SELECT kind, status, result_payload FROM excel_ai_convert_chunks WHERE job_id = $1 ORDER BY chunk_index`,
      [jobId],
    )
    if (job.total_chunks === 0) {
      const assembled = assembleExcelAiConvertJobResult(job, chunkRows)
      const meta = { ...(job.job_meta ?? {}), previewRows: assembled.previewRows, assembledFileName: assembled.fileName }
      const saved = await pool.query(
        `UPDATE excel_ai_convert_jobs SET
          status = 'completed',
          stage = 'completed',
          result_file = $2,
          result_summary = $3,
          job_meta = $4::jsonb,
          converted_rows = $5,
          error_message = NULL,
          finished_at = NOW(),
          expires_at = NOW() + ($6::bigint * INTERVAL '1 millisecond'),
          updated_at = NOW()
         WHERE job_id = $1 AND status IN ('queued', 'running')`,
        [
          jobId,
          assembled.result_file,
          JSON.stringify(assembled.result_summary),
          JSON.stringify(meta),
          assembled.summary.convertedRows,
          FINISHED_JOB_TTL_MS,
        ],
      )
      const { rows: updated } = await pool.query(`SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1`, [jobId])
      if (saved.rowCount && options.onJobFinished && updated[0]) {
        await options.onJobFinished(updated[0])
      }
      return
    }
    if (job.completed_chunks === 0) {
      await pool.query(
        `UPDATE excel_ai_convert_jobs SET
          status = 'failed', stage = 'failed',
          error_message = COALESCE(error_message, '모든 변환 구간이 실패했습니다.'),
          finished_at = NOW(),
          expires_at = NOW() + ($2::bigint * INTERVAL '1 millisecond'),
          updated_at = NOW()
         WHERE job_id = $1 AND status IN ('queued', 'running')`,
        [jobId, FINISHED_JOB_TTL_MS],
      )
      return
    }
    const assembled = assembleExcelAiConvertJobResult(job, chunkRows)
    const failed = job.failed_chunks > 0
    const nextStatus = failed ? 'partial_failed' : 'completed'
    const meta = { ...(job.job_meta ?? {}), previewRows: assembled.previewRows, assembledFileName: assembled.fileName }
    if (failed) {
      meta.errorStatus = 502
    }
    const saved = await pool.query(
      `UPDATE excel_ai_convert_jobs SET
        status = $2,
        stage = $2,
        result_file = $3,
        result_summary = $4,
        job_meta = $5::jsonb,
        converted_rows = $6,
        error_message = CASE WHEN $7 THEN COALESCE(error_message, $8) ELSE NULL END,
        finished_at = NOW(),
        expires_at = NOW() + ($9::bigint * INTERVAL '1 millisecond'),
        updated_at = NOW()
       WHERE job_id = $1 AND status IN ('queued', 'running')`,
      [
        jobId,
        nextStatus,
        assembled.result_file,
        JSON.stringify(assembled.result_summary),
        JSON.stringify(meta),
        assembled.summary.convertedRows,
        failed,
        `${job.failed_chunks}개 구간 변환에 실패했습니다. 실패 구간만 재시도할 수 있습니다.`,
        FINISHED_JOB_TTL_MS,
      ],
    )
    const { rows: updated } = await pool.query(`SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1`, [jobId])
    if (saved.rowCount && options.onJobFinished && updated[0]) {
      await options.onJobFinished(updated[0])
    }
  }

  return {
    instanceId,
    purgeExpired,
    reconcileJobsAndChunks,
    hasPendingWork,
    renewChunkLease(jobId, chunkIndex) {
      return pool.query(
        `UPDATE excel_ai_convert_chunks SET
          lease_expires_at = NOW() + ($3::bigint * INTERVAL '1 millisecond'),
          updated_at = NOW()
         WHERE job_id = $1 AND chunk_index = $2
           AND lease_owner = $4 AND status = 'running'`,
        [jobId, chunkIndex, CHUNK_LEASE_MS, instanceId],
      )
    },

    async createJob({ userId, gaId, buffer, originalFileName, mimeType, env = process.env }) {
      await purgeExpired()
      if ((await countActiveJobs()) >= MAX_STORED_JOBS) {
        throw Object.assign(new Error('TOO_MANY_JOBS'), { code: 'TOO_MANY_JOBS', status: 429, message: '현재 AI 변환 요청이 많습니다. 잠시 후 다시 시도해 주세요.' })
      }
      if ((await countRunningForUser(userId)) >= MAX_RUNNING_JOBS_PER_USER) {
        throw Object.assign(new Error('TOO_MANY_RUNNING_JOBS'), {
          code: 'TOO_MANY_RUNNING_JOBS',
          status: 429,
          message: '이미 진행 중인 AI 변환 작업이 있습니다. 완료된 뒤 다시 시도해 주세요.',
        })
      }

      const jobId = crypto.randomUUID()
      const planned = planExcelAiConvertJobChunks(buffer, { originalFileName, mimeType, env })
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(
          `INSERT INTO excel_ai_convert_jobs (
            job_id, user_id, ga_id, status, stage, mode, original_file_name, mime_type,
            total_chunks, job_meta, source_file
          ) VALUES ($1, $2, $3, 'running', $4, $5, $6, $7, $8, $9::jsonb, $10)`,
          [
            jobId,
            userId,
            gaId,
            planned.totalChunks > 0 ? 'ai' : 'processing',
            planned.mode,
            originalFileName,
            mimeType ?? null,
            planned.totalChunks,
            JSON.stringify(planned.jobMeta),
            buffer,
          ],
        )
        for (const c of planned.chunks) {
          await client.query(
            `INSERT INTO excel_ai_convert_chunks (job_id, chunk_index, kind, input_payload)
             VALUES ($1, $2, $3, $4::jsonb)`,
            [jobId, c.chunkIndex, c.kind, JSON.stringify(c.input_payload)],
          )
        }
        await client.query(`UPDATE excel_ai_convert_jobs SET source_file = NULL WHERE job_id = $1`, [jobId])
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      } finally {
        client.release()
      }
      const { rows } = await pool.query(`SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1`, [jobId])
      if (planned.totalChunks === 0) {
        await finalizeJobIfReady(jobId)
        const { rows: after } = await pool.query(`SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1`, [jobId])
        return rowToPublic(after[0], false)
      }
      return rowToPublic(rows[0], false)
    },

    async getJobForUser(jobId, access) {
      await purgeExpired()
      const { rows } = await pool.query(
        `SELECT * FROM excel_ai_convert_jobs
         WHERE job_id = $1 AND user_id = $2 AND ga_id = $3 AND dismissed_at IS NULL`,
        [jobId, access.userId, access.gaId],
      )
      if (!rows[0]) {
        return null
      }
      return rowToPublic(rows[0])
    },

    async getCurrentJobForUser(access) {
      await purgeExpired()
      const { rows } = await pool.query(
        `SELECT * FROM excel_ai_convert_jobs
         WHERE user_id = $1 AND ga_id = $2 AND dismissed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [access.userId, access.gaId],
      )
      const job = rows[0]
      if (!job) {
        return null
      }
      if (['queued', 'running', 'completed', 'partial_failed'].includes(job.status)) {
        return rowToPublic(job)
      }
      return null
    },

    async dismissJob(jobId, access) {
      const { rowCount } = await pool.query(
        `UPDATE excel_ai_convert_jobs SET dismissed_at = NOW(), updated_at = NOW()
         WHERE job_id = $1 AND user_id = $2 AND ga_id = $3`,
        [jobId, access.userId, access.gaId],
      )
      return rowCount > 0
    },

    async retryFailedChunks(jobId, access) {
      const { rows } = await pool.query(
        `SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1 AND user_id = $2 AND ga_id = $3`,
        [jobId, access.userId, access.gaId],
      )
      const job = rows[0]
      if (!job) {
        return null
      }
      if (job.status !== 'partial_failed') {
        throw Object.assign(new Error('INVALID_JOB_STATE'), {
          code: 'INVALID_JOB_STATE',
          status: 400,
          message: '부분 실패 상태의 작업만 재시도할 수 있습니다.',
        })
      }
      await pool.query(
        `WITH retry AS (
          UPDATE excel_ai_convert_jobs j SET
            status = 'running', stage = 'ai', error_message = NULL,
            failed_chunks = (SELECT COUNT(*)::int FROM excel_ai_convert_chunks c
              WHERE c.job_id = j.job_id AND c.status = 'failed' AND c.input_payload IS NULL),
            job_meta = jsonb_set(job_meta, '{retryStartedAt}', to_jsonb(NOW())),
            finished_at = NULL, expires_at = NULL, result_file = NULL, result_summary = NULL, updated_at = NOW()
          WHERE j.job_id = $1 AND j.status = 'partial_failed'
            AND EXISTS (SELECT 1 FROM excel_ai_convert_chunks c WHERE c.job_id = j.job_id
              AND c.status = 'failed' AND c.input_payload IS NOT NULL)
          RETURNING j.job_id
        )
        UPDATE excel_ai_convert_chunks SET
          status = 'pending', result_payload = NULL, attempts = 0,
          lease_owner = NULL, lease_expires_at = NULL, last_error_code = NULL
         WHERE job_id IN (SELECT job_id FROM retry) AND status = 'failed' AND input_payload IS NOT NULL`,
        [jobId],
      )
      const { rows: updated } = await pool.query(`SELECT * FROM excel_ai_convert_jobs WHERE job_id = $1`, [jobId])
      return rowToPublic(updated[0])
    },

    async claimNextChunk() {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const { rows: picked } = await client.query(
          `SELECT c.job_id, c.chunk_index
           FROM excel_ai_convert_chunks c
           JOIN excel_ai_convert_jobs j ON j.job_id = c.job_id
           WHERE j.status IN ('queued', 'running')
             AND c.status IN ('pending', 'running')
             AND (c.status = 'pending' OR c.lease_expires_at < NOW())
             AND c.attempts < $1
             AND (
               c.kind = 'tabular_mapping'
               OR NOT EXISTS (
                 SELECT 1 FROM excel_ai_convert_chunks m
                 WHERE m.job_id = c.job_id AND m.kind = 'tabular_mapping'
                   AND m.status <> 'completed'
               )
             )
           ORDER BY j.created_at, c.chunk_index
           FOR UPDATE OF c SKIP LOCKED
           LIMIT 1`,
          [CHUNK_MAX_ATTEMPTS],
        )
        if (!picked[0]) {
          await client.query('COMMIT')
          return null
        }
        const { job_id: jobId, chunk_index: chunkIndex } = picked[0]
        const { rows } = await client.query(
          `UPDATE excel_ai_convert_chunks c SET
            status = 'running',
            lease_owner = $1,
            lease_expires_at = NOW() + ($2::bigint * INTERVAL '1 millisecond'),
            attempts = attempts + 1,
            updated_at = NOW()
           WHERE c.job_id = $3 AND c.chunk_index = $4
           RETURNING c.*`,
          [instanceId, CHUNK_LEASE_MS, jobId, chunkIndex],
        )
        const { rows: jobRows } = await client.query(
          `SELECT job_meta, COALESCE((job_meta->>'retryStartedAt')::timestamptz, created_at) AS created_at, mode FROM excel_ai_convert_jobs WHERE job_id = $1`,
          [jobId],
        )
        await client.query('COMMIT')
        const r = rows[0]
        const j = jobRows[0]
        return {
          job: {
            job_id: r.job_id,
            job_meta: j?.job_meta,
            created_at: j?.created_at,
            mode: j?.mode,
          },
          chunk: r,
        }
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      } finally {
        client.release()
      }
    },

    async completeChunk(jobId, chunkIndex, result_payload) {
      if (result_payload?.columnMap) {
        await pool.query(
          `UPDATE excel_ai_convert_jobs SET
            job_meta = jsonb_set(
              COALESCE(job_meta, '{}'::jsonb),
              '{columnMap}',
              $2::jsonb,
              true
            ),
            updated_at = NOW()
           WHERE job_id = $1`,
          [jobId, JSON.stringify(result_payload.columnMap)],
        )
      }
      const convertedInc = result_payload?.convertedRows ?? result_payload?.basicRows?.length ?? 0
      const { rows: completedRows } = await pool.query(
        `UPDATE excel_ai_convert_chunks SET
          status = 'completed',
          result_payload = $3::jsonb,
          input_payload = NULL,
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = NOW()
         WHERE job_id = $1 AND chunk_index = $2
           AND status = 'running' AND lease_owner = $4
         RETURNING chunk_index`,
        [jobId, chunkIndex, JSON.stringify(result_payload), instanceId],
      )
      if (!completedRows[0]) {
        return
      }
      await pool.query(
        `UPDATE excel_ai_convert_jobs SET
          completed_chunks = completed_chunks + 1,
          converted_rows = converted_rows + $2,
          stage = 'ai',
          updated_at = NOW()
         WHERE job_id = $1`,
        [jobId, convertedInc],
      )
      await finalizeJobIfReady(jobId)
    },

    async failChunk(jobId, chunkIndex, errorInfo) {
      const { rows } = await pool.query(
        `SELECT attempts, status, kind FROM excel_ai_convert_chunks
         WHERE job_id = $1 AND chunk_index = $2
           AND status = 'running' AND lease_owner = $3`,
        [jobId, chunkIndex, instanceId],
      )
      const chunk = rows[0]
      if (!chunk) {
        return
      }
      const terminal = chunk.attempts >= CHUNK_MAX_ATTEMPTS
      await pool.query(
        `UPDATE excel_ai_convert_chunks SET
          status = $3,
          last_error_code = $4,
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = NOW()
         WHERE job_id = $1 AND chunk_index = $2`,
        [jobId, chunkIndex, terminal ? 'failed' : 'pending', errorInfo.last_error_code],
      )
      if (terminal) {
        await pool.query(
          `UPDATE excel_ai_convert_jobs SET
            failed_chunks = failed_chunks + 1,
            error_message = $2,
            job_meta = jsonb_set(COALESCE(job_meta, '{}'::jsonb), '{errorStatus}', $3::jsonb, true),
            updated_at = NOW()
           WHERE job_id = $1`,
          [jobId, errorInfo.message, JSON.stringify(errorInfo.status)],
        )
        if (chunk.kind === 'tabular_mapping') {
          await failPendingTabularRowChunks(jobId)
        }
      }
      await finalizeJobIfReady(jobId)
    },
  }
}
