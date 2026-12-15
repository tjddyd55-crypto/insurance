import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'

import { buildMaterialShareObjectKey } from './materialShareStorageKeys.js'
import {
  deleteMaterialShareObjectsBestEffort,
  getMaterialShareObjectBuffer,
  putMaterialShareObject,
} from './materialShareR2.js'
import { buildMaterialShareThumb } from './materialShareThumbs.js'
import { markMaterialShareFileThumbPending } from './materialShareThumbEnqueue.js'
import { loadMaterialShareSettings } from './materialShareSettings.js'

const STALE_PROCESSING_MS = 10 * 60 * 1000
export const MAX_ATTEMPTS = 3
const MAX_OUTPUT_PDF_BYTES = 100 * 1024 * 1024
const MAX_PAGES = 300
const DEFAULT_TIMEOUT_MS = Number(process.env.MATERIAL_SHARE_CONVERT_TIMEOUT_MS) || 120_000

/** Postgres undefined_table — initDb 이전 워커 틱 등 */
export function isMaterialShareDbSchemaNotReadyError(err) {
  return String(err?.code ?? '') === '42P01'
}

/**
 * @param {import('pg').Pool} pool
 */
export async function reclaimStaleProcessingJobs(pool) {
  await pool.query(
    `UPDATE material_share_files SET
      conversion_status = CASE
        WHEN conversion_attempts >= $2 THEN 'failed'
        ELSE 'pending'
      END,
      conversion_error = CASE
        WHEN conversion_attempts >= $2 THEN COALESCE(conversion_error, '변환 작업이 중단되었습니다. 다시 시도해 주세요.')
        ELSE conversion_error
      END,
      conversion_locked_at = NULL,
      updated_at = NOW()
     WHERE conversion_status = 'processing'
       AND conversion_locked_at IS NOT NULL
       AND conversion_locked_at < NOW() - ($1::INT * INTERVAL '1 millisecond')`,
    [STALE_PROCESSING_MS, MAX_ATTEMPTS],
  )
}

/**
 * @param {import('pg').Pool} pool
 * @returns {Promise<object | null>}
 */
export async function claimNextConversionJob(pool) {
  await reclaimStaleProcessingJobs(pool)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `UPDATE material_share_files SET
        conversion_status = 'processing',
        conversion_locked_at = NOW(),
        conversion_attempts = conversion_attempts + 1,
        updated_at = NOW()
       WHERE id = (
         SELECT id FROM material_share_files
         WHERE conversion_status = 'pending'
           AND kind = 'office'
           AND conversion_attempts < $1
         ORDER BY id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING *`,
      [MAX_ATTEMPTS],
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
 * @param {string} status
 * @param {string | null} error
 * @param {{ pdfKey?: string, thumbKey?: string, pageCount?: number }} extra
 */
export async function finishConversionJob(pool, fileId, status, error, extra = {}) {
  await pool.query(
    `UPDATE material_share_files SET
      conversion_status = $2,
      conversion_error = $3,
      pdf_storage_key = COALESCE($4::text, pdf_storage_key),
      thumb_storage_key = COALESCE($5::text, thumb_storage_key),
      thumb_status = CASE WHEN $5::text IS NOT NULL THEN 'done' ELSE thumb_status END,
      thumb_updated_at = CASE WHEN $5::text IS NOT NULL THEN NOW() ELSE thumb_updated_at END,
      page_count = COALESCE($6::int, page_count),
      conversion_locked_at = NULL,
      updated_at = NOW()
     WHERE id = $1`,
    [
      fileId,
      status,
      error,
      extra.pdfKey ?? null,
      extra.thumbKey ?? null,
      extra.pageCount ?? null,
    ],
  )
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} materialId
 * @param {number} fileId
 * @param {{ pdfKey: string, thumbKey: string | null, pageCount: number }} artifacts
 * @returns {Promise<boolean>} true if committed
 */
export async function commitConversionIfMaterialActive(pool, materialId, fileId, artifacts) {
  const { rows } = await pool.query(
    `UPDATE material_share_files SET
      conversion_status = 'done',
      conversion_error = NULL,
      pdf_storage_key = $3::text,
      thumb_storage_key = $4::text,
      thumb_status = CASE WHEN $4::text IS NOT NULL THEN 'done' ELSE thumb_status END,
      thumb_updated_at = CASE WHEN $4::text IS NOT NULL THEN NOW() ELSE thumb_updated_at END,
      page_count = $5::int,
      conversion_locked_at = NULL,
      updated_at = NOW()
     WHERE id = $2
       AND EXISTS (
         SELECT 1 FROM material_shares m
         WHERE m.id = $1 AND m.deleted_at IS NULL
       )
     RETURNING id`,
    [materialId, fileId, artifacts.pdfKey, artifacts.thumbKey, artifacts.pageCount],
  )
  return rows.length > 0
}

/**
 * @returns {Promise<string>}
 */
export function resolveSofficePath() {
  const fromEnv = String(process.env.SOFFICE_PATH ?? '').trim()
  if (fromEnv) return fromEnv
  return process.platform === 'win32' ? 'soffice.exe' : 'soffice'
}

/**
 * @param {string} inputPath
 * @param {string} outDir
 * @param {string} profileDir
 * @param {number} timeoutMs
 */
export function runSofficeConvert(inputPath, outDir, profileDir, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const soffice = resolveSofficePath()
  const userInstall = `file://${profileDir.replace(/\\/g, '/')}`
  const args = [
    '--headless',
    '--norestore',
    '--nologo',
    '--nodefault',
    '--nolockcheck',
    '--nofirststartwizard',
    `-env:UserInstallation=${userInstall}`,
    '--convert-to',
    'pdf',
    '--outdir',
    outDir,
    inputPath,
  ]

  return new Promise((resolve, reject) => {
    const child = spawn(soffice, args, {
      detached: process.platform !== 'win32',
      stdio: 'ignore',
      env: { ...process.env, HOME: profileDir },
    })
    let done = false
    const timer = setTimeout(() => {
      if (done) return
      done = true
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
      reject(Object.assign(new Error('변환 시간 초과'), { code: 'TIMEOUT' }))
    }, timeoutMs)

    child.on('error', (err) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (err.code === 'ENOENT') {
        reject(Object.assign(new Error('문서 변환 엔진이 설치되어 있지 않습니다'), { code: 'ENOENT' }))
      } else {
        reject(err)
      }
    })
    child.on('exit', (code) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(Object.assign(new Error('문서 변환에 실패했습니다'), { code: 'EXIT', exitCode: code }))
    })
  })
}

async function failConversionAfterJobError(pool, job, message, log) {
  const attempts = Number(job.conversion_attempts) || 0
  const finalStatus = attempts >= MAX_ATTEMPTS ? 'failed' : 'pending'
  try {
    await finishConversionJob(pool, job.id, finalStatus, message)
  } catch (finishErr) {
    log.error?.('[material-share] finishConversionJob after error', finishErr)
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {object} job
 * @param {{ log?: Console }} opts
 */
export async function processMaterialShareConversionJob(pool, job, opts = {}) {
  const log = opts.log ?? console
  const settings = await loadMaterialShareSettings(pool)
  const readMaxBytes = Math.max(settings.maxFileBytes, MAX_OUTPUT_PDF_BYTES)
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'ms-conv-'))
  const profileDir = path.join(tmpRoot, 'profile')
  const outDir = path.join(tmpRoot, 'out')
  const writtenKeys = []

  try {
    await mkdir(profileDir, { recursive: true })
    await mkdir(outDir, { recursive: true })

    const original = await getMaterialShareObjectBuffer(job.storage_key, { maxBytes: readMaxBytes })
    if (original.length > settings.maxFileBytes) {
      await finishConversionJob(pool, job.id, 'failed', '파일 크기가 한도를 초과합니다.')
      return
    }

    const inputName = `input.${job.ext || 'bin'}`
    const inputPath = path.join(tmpRoot, inputName)
    const { writeFile } = await import('node:fs/promises')
    await writeFile(inputPath, original)

    try {
      await runSofficeConvert(inputPath, outDir, profileDir)
    } catch (err) {
      const msg =
        err?.code === 'TIMEOUT'
          ? '변환 시간 초과'
          : err?.code === 'ENOENT'
            ? '문서 변환 엔진이 설치되어 있지 않습니다'
            : '문서 변환에 실패했습니다'
      await failConversionAfterJobError(pool, job, msg, log)
      return
    }

    const pdfName = inputName.replace(/\.[^.]+$/, '.pdf')
    const pdfPath = path.join(outDir, pdfName)
    let pdfBuf
    try {
      pdfBuf = await readFile(pdfPath)
    } catch {
      await finishConversionJob(pool, job.id, 'failed', '변환된 PDF를 찾을 수 없습니다.')
      return
    }
    if (pdfBuf.length > MAX_OUTPUT_PDF_BYTES) {
      await finishConversionJob(pool, job.id, 'failed', '변환된 PDF 크기가 한도를 초과합니다.')
      return
    }

    let pageCount
    try {
      const doc = await PDFDocument.load(pdfBuf, { ignoreEncryption: true })
      pageCount = doc.getPageCount()
    } catch {
      await finishConversionJob(pool, job.id, 'failed', 'PDF 페이지 수를 확인할 수 없습니다.')
      return
    }
    if (pageCount > MAX_PAGES) {
      await finishConversionJob(pool, job.id, 'failed', '페이지 수가 한도를 초과합니다.')
      return
    }

    const { rows: matRows } = await pool.query(
      `SELECT owner_user_id, id AS material_id, deleted_at
       FROM material_shares WHERE id = $1`,
      [job.material_id],
    )
    const mat = matRows[0]
    if (!mat || mat.deleted_at) {
      await finishConversionJob(pool, job.id, 'failed', '자료를 찾을 수 없습니다.')
      return
    }

    const pdfKey = buildMaterialShareObjectKey({
      ownerUserId: mat.owner_user_id,
      materialId: mat.material_id,
      fileId: job.id,
      variant: 'converted.pdf',
    })
    await putMaterialShareObject(pdfKey, pdfBuf, 'application/pdf')
    writtenKeys.push(pdfKey)

    let thumbKey = null
    try {
      const thumbBuf = await buildMaterialShareThumb(pdfBuf, 'application/pdf')
      thumbKey = buildMaterialShareObjectKey({
        ownerUserId: mat.owner_user_id,
        materialId: mat.material_id,
        fileId: job.id,
        variant: 'thumb.jpg',
      })
      await putMaterialShareObject(thumbKey, thumbBuf, 'image/jpeg')
      writtenKeys.push(thumbKey)
    } catch (thumbErr) {
      log.warn?.('[material-share] conversion thumb failed', thumbErr)
      await markMaterialShareFileThumbPending(pool, job.id)
    }

    const committed = await commitConversionIfMaterialActive(pool, mat.material_id, job.id, {
      pdfKey,
      thumbKey,
      pageCount,
    })
    if (!committed) {
      await deleteMaterialShareObjectsBestEffort(writtenKeys, log)
      await finishConversionJob(pool, job.id, 'failed', '자료가 삭제되어 변환 결과를 저장하지 않았습니다.')
    }
  } catch (err) {
    log.error?.('[material-share] conversion job error', err)
    if (writtenKeys.length) {
      await deleteMaterialShareObjectsBestEffort(writtenKeys, log)
    }
    const msg = err instanceof Error ? err.message : '변환 중 오류가 발생했습니다.'
    await failConversionAfterJobError(pool, job, msg, log)
  } finally {
    await rm(tmpRoot, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ log?: Console, pollMs?: number }} opts
 */
export function startMaterialShareConversionWorker(pool, opts = {}) {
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

  const tick = async () => {
    if (stopped || busy) return
    busy = true
    try {
      const job = await claimNextConversionJob(pool)
      if (job) {
        await processMaterialShareConversionJob(pool, job, { log })
      }
    } catch (err) {
      if (isMaterialShareDbSchemaNotReadyError(err)) {
        log.debug?.('[material-share] conversion worker: DB schema not ready')
      } else {
        log.error?.('[material-share] conversion worker', err)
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