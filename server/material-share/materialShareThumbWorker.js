import { buildMaterialShareObjectKey } from './materialShareStorageKeys.js'
import {
  getMaterialShareObjectBuffer,
  putMaterialShareObject,
} from './materialShareR2.js'
import { buildMaterialShareThumb } from './materialShareThumbs.js'
import { renderMaterialShareHtmlThumbJpeg, CHROMIUM_MISSING_MSG } from './materialShareHtmlThumbRenderer.js'
import { computeAndPersistMaterialShareHtmlScriptSupport } from './materialShareService.js'
import { isMaterialShareDbSchemaNotReadyError, MAX_ATTEMPTS } from './materialShareConversionWorker.js'
import { loadMaterialShareSettings } from './materialShareSettings.js'
import { runtimeEnqueueThumbBackfill } from './materialShareThumbEnqueue.js'

const STALE_PROCESSING_MS = 5 * 60 * 1000
export const THUMB_MAX_ATTEMPTS = MAX_ATTEMPTS

/**
 * @param {import('pg').Pool} pool
 */
export async function reclaimStaleThumbJobs(pool) {
  await pool.query(
    `UPDATE material_share_files SET
      thumb_status = CASE
        WHEN thumb_attempts >= $2 THEN 'failed'
        ELSE 'pending'
      END,
      thumb_error = CASE
        WHEN thumb_attempts >= $2 THEN COALESCE(thumb_error, '썸네일 작업이 중단되었습니다.')
        ELSE thumb_error
      END,
      thumb_locked_at = NULL,
      thumb_updated_at = NOW(),
      updated_at = NOW()
     WHERE thumb_status = 'processing'
       AND thumb_locked_at IS NOT NULL
       AND thumb_locked_at < NOW() - ($1::INT * INTERVAL '1 millisecond')`,
    [STALE_PROCESSING_MS, THUMB_MAX_ATTEMPTS],
  )
}

/**
 * @param {import('pg').Pool} pool
 */
export async function claimNextThumbJob(pool) {
  await reclaimStaleThumbJobs(pool)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `UPDATE material_share_files SET
        thumb_status = 'processing',
        thumb_locked_at = NOW(),
        thumb_attempts = thumb_attempts + 1,
        thumb_updated_at = NOW(),
        updated_at = NOW()
       WHERE id = (
         SELECT f.id FROM material_share_files f
         JOIN material_shares m ON m.id = f.material_id AND m.deleted_at IS NULL
         WHERE f.thumb_status = 'pending'
           AND f.thumb_attempts < $1
           AND (
             f.kind IN ('image', 'pdf', 'html')
             OR (f.kind = 'office' AND f.conversion_status = 'done')
           )
         ORDER BY f.id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING *`,
      [THUMB_MAX_ATTEMPTS],
    )
    await client.query('COMMIT')
    return rows[0] ?? null
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} fileId
 * @param {'done'|'failed'|'pending'} status
 * @param {string | null} error
 * @param {{ thumbKey?: string | null }} [extra]
 */
async function finishThumbJob(pool, fileId, status, error, extra = {}) {
  await pool.query(
    `UPDATE material_share_files SET
      thumb_status = $2,
      thumb_error = $3,
      thumb_storage_key = COALESCE($4, thumb_storage_key),
      thumb_locked_at = NULL,
      thumb_updated_at = NOW(),
      updated_at = NOW()
     WHERE id = $1`,
    [fileId, status, error, extra.thumbKey ?? null],
  )
}

/**
 * @param {object} job
 * @param {import('pg').Pool} pool
 * @param {{ log?: Console }} opts
 */
export async function processMaterialShareThumbJob(pool, job, opts = {}) {
  const log = opts.log ?? console
  const settings = await loadMaterialShareSettings(pool)
  const maxBytes = Math.min(settings.maxFileBytes, 100 * 1024 * 1024)

  const { rows: matRows } = await pool.query(
    `SELECT owner_user_id, deleted_at FROM material_shares WHERE id = $1`,
    [job.material_id],
  )
  const mat = matRows[0]
  if (!mat || mat.deleted_at) {
    await finishThumbJob(pool, job.id, 'failed', '자료를 찾을 수 없습니다.')
    return
  }

  try {
    let sourceBuf
    let mimeType

    if (job.kind === 'html') {
      sourceBuf = await getMaterialShareObjectBuffer(job.storage_key, { maxBytes })
      if (!job.html_script_support) {
        await computeAndPersistMaterialShareHtmlScriptSupport(pool, job, maxBytes)
      }
      const thumbBuf = await renderMaterialShareHtmlThumbJpeg(sourceBuf.toString('utf8'))
      const thumbKey = buildMaterialShareObjectKey({
        ownerUserId: mat.owner_user_id,
        materialId: job.material_id,
        fileId: job.id,
        variant: 'thumb.jpg',
      })
      await putMaterialShareObject(thumbKey, thumbBuf, 'image/jpeg')
      await finishThumbJob(pool, job.id, 'done', null, { thumbKey })
      return
    }

    if (job.kind === 'office') {
      if (!job.pdf_storage_key) {
        await finishThumbJob(pool, job.id, 'pending', null)
        return
      }
      sourceBuf = await getMaterialShareObjectBuffer(job.pdf_storage_key, { maxBytes })
      mimeType = 'application/pdf'
    } else if (job.kind === 'pdf') {
      sourceBuf = await getMaterialShareObjectBuffer(job.storage_key, { maxBytes })
      mimeType = 'application/pdf'
    } else if (job.kind === 'image') {
      sourceBuf = await getMaterialShareObjectBuffer(job.storage_key, { maxBytes })
      mimeType = job.mime_type || 'image/jpeg'
    } else {
      await finishThumbJob(pool, job.id, 'failed', '썸네일을 만들 수 없는 형식입니다.')
      return
    }

    const thumbBuf = await buildMaterialShareThumb(sourceBuf, mimeType)
    const thumbKey = buildMaterialShareObjectKey({
      ownerUserId: mat.owner_user_id,
      materialId: job.material_id,
      fileId: job.id,
      variant: 'thumb.jpg',
    })
    await putMaterialShareObject(thumbKey, thumbBuf, 'image/jpeg')
    await finishThumbJob(pool, job.id, 'done', null, { thumbKey })
  } catch (err) {
    const code = String(err?.code ?? '')
    const msg =
      code === 'CHROMIUM_MISSING'
        ? CHROMIUM_MISSING_MSG
        : err instanceof Error
          ? err.message
          : '썸네일 생성 중 오류가 발생했습니다.'
    log.warn?.('[material-share] thumb job failed', job.id, msg)
    const attempts = Number(job.thumb_attempts) || 1
    const nextStatus = attempts >= THUMB_MAX_ATTEMPTS ? 'failed' : 'pending'
    await finishThumbJob(pool, job.id, nextStatus, msg.slice(0, 500))
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ log?: Console, pollMs?: number }} opts
 */
export function startMaterialShareThumbWorker(pool, opts = {}) {
  if (process.env.MATERIAL_SHARE_CONVERSION_WORKER === '0') {
    return { stop() {} }
  }
  if (process.env.NODE_ENV === 'test') {
    return { stop() {} }
  }
  const pollMs = opts.pollMs ?? 5000
  const log = opts.log ?? console
  let stopped = false
  let busy = false
  let backfillDone = false

  const tick = async () => {
    if (stopped || busy) return
    busy = true
    try {
      if (!backfillDone) {
        try {
          const n = await runtimeEnqueueThumbBackfill(pool)
          if (n > 0) log.info?.(`[material-share] thumb backfill enqueued ${n} file(s)`)
        } catch (err) {
          if (!isMaterialShareDbSchemaNotReadyError(err)) {
            log.warn?.('[material-share] thumb backfill', err)
          }
        }
        backfillDone = true
      }
      const job = await claimNextThumbJob(pool)
      if (job) {
        await processMaterialShareThumbJob(pool, job, { log })
      }
    } catch (err) {
      if (isMaterialShareDbSchemaNotReadyError(err)) {
        log.debug?.('[material-share] thumb worker: DB schema not ready')
      } else {
        log.error?.('[material-share] thumb worker', err)
      }
    } finally {
      busy = false
    }
  }

  const timer = setInterval(() => {
    tick().catch(() => {})
  }, pollMs)
  if (typeof timer.unref === 'function') timer.unref()
  tick().catch(() => {})

  return {
    stop() {
      stopped = true
      clearInterval(timer)
    },
  }
}