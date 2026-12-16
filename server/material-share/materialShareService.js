import { readFile, unlink } from 'node:fs/promises'

import { buildMaterialShareObjectKey } from './materialShareStorageKeys.js'
import {
  classifyUploadFile,
  fileExtFromName,
  isKindAllowedBySettings,
} from './materialShareFileValidation.js'
import { generateMaterialShareToken, normalizeMaterialShareToken } from './materialShareToken.js'
import {
  deleteMaterialShareObjectsBestEffort,
  getMaterialShareObjectBuffer,
  pipeMaterialShareObjectToResponse,
  putMaterialShareObject,
} from './materialShareR2.js'
import { loadMaterialShareSettings, settingsForClient } from './materialShareSettings.js'
import { buildMaterialShareOgImageUrl, buildMaterialSharePageUrl } from './materialSharePublicMeta.js'
import { buildMaterialShareThumb } from './materialShareThumbs.js'
import { countPdfPages } from './materialSharePdfUtils.js'
import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'
import { MATERIAL_SHARE_HTML_CSP } from './materialShareHtmlCsp.js'
import {
  analyzeMaterialShareHtmlScriptSupport,
} from './materialShareHtmlScriptSupport.js'
import { shouldCountMaterialShareView } from './materialShareViewDedupe.js'
import {
  buildMaterialShareContentDisposition,
  normalizeMaterialShareOriginalName,
} from './materialShareFilename.js'
import {
  computeMaterialEffectiveThumb,
  mapFileThumbUiStatus,
  pickEffectiveThumbFile,
} from './materialShareEffectiveThumb.js'
import {
  enqueueMaterialShareThumbRegeneration,
  enqueueSingleMaterialShareThumbRegeneration,
  runtimeEnqueueThumbBackfill,
} from './materialShareThumbEnqueue.js'

export {
  MATERIAL_SHARE_HTML_CSP,
  sanitizeMaterialShareHtml,
  analyzeMaterialShareHtmlScriptSupport,
}

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function resolveMaterialShareOwner(req, res) {
  const userId = String(req.user?.id ?? '').trim()
  const gaIdRaw = req.user?.gaId
  const gaId =
    gaIdRaw == null || gaIdRaw === ''
      ? null
      : Number.isInteger(Number(gaIdRaw)) && Number(gaIdRaw) > 0
        ? Number(gaIdRaw)
        : null
  if (!userId) {
    res.status(401).json({ message: '로그인이 필요합니다.' })
    return null
  }
  return { userId, gaId }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 */
export async function loadOwnedMaterialRow(pool, userId, materialId) {
  const { rows } = await pool.query(
    `SELECT * FROM material_shares
     WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL`,
    [materialId, userId],
  )
  return rows[0] ?? null
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 */
export async function getUserUsage(pool, userId) {
  const { rows } = await pool.query(
    `SELECT
       COUNT(DISTINCT m.id)::INT AS material_count,
       COALESCE(SUM(f.size_bytes), 0)::BIGINT AS used_bytes
     FROM material_shares m
     LEFT JOIN material_share_files f ON f.material_id = m.id
     WHERE m.owner_user_id = $1 AND m.deleted_at IS NULL`,
    [userId],
  )
  const row = rows[0] ?? { material_count: 0, used_bytes: 0 }
  return {
    materialCount: Number(row.material_count) || 0,
    usedBytes: Number(row.used_bytes) || 0,
  }
}

function mapFileRow(row, req, materialId, token) {
  const fileId = String(row.id)
  const base = `/api/public/material-shares/${encodeURIComponent(token)}`
  const viewUrl =
    row.kind === 'html'
      ? `${base}/html/${fileId}`
      : `${base}/files/${fileId}`
  const pdfUrl =
    row.kind === 'office' && row.conversion_status === 'done'
      ? `${base}/files/${fileId}`
      : row.kind === 'pdf'
        ? `${base}/files/${fileId}`
        : undefined
  let status = 'ready'
  if (row.kind === 'office') {
    if (row.conversion_status === 'pending' || row.conversion_status === 'processing') {
      status = 'pending'
    } else if (row.conversion_status === 'failed') {
      status = 'failed'
    } else if (row.conversion_status === 'done') {
      status = 'ready'
    } else {
      status = 'pending'
    }
  }
  return {
    id: fileId,
    kind: row.kind,
    originalName: row.original_name,
    mimeType: row.mime_type,
    ext: row.ext,
    sizeBytes: Number(row.size_bytes) || 0,
    sortOrder: Number(row.sort_order) || 0,
    conversionStatus: row.conversion_status,
    conversionError: row.conversion_error,
    pageCount: row.page_count != null ? Number(row.page_count) : null,
    viewUrl: req ? undefined : viewUrl,
    ownerPreviewPath: `/api/material-shares/${materialId}/files/${fileId}/content`,
  }
}

function mapOwnerFileRow(row, materialId) {
  const base = {
    id: String(row.id),
    kind: row.kind,
    originalName: row.original_name,
    mimeType: row.mime_type,
    ext: row.ext,
    sizeBytes: Number(row.size_bytes) || 0,
    sortOrder: Number(row.sort_order) || 0,
    conversionStatus: row.conversion_status,
    conversionError: row.conversion_error,
    pageCount: row.page_count != null ? Number(row.page_count) : null,
    hasThumb: Boolean(row.thumb_storage_key),
    thumbStatus: mapFileThumbUiStatus(row),
    thumbError: row.thumb_error ? String(row.thumb_error) : null,
    ownerPreviewPath: `/api/material-shares/${materialId}/files/${row.id}/content`,
  }
  if (row.kind === 'html' && row.html_script_support) {
    base.htmlScriptSupport = row.html_script_support
  }
  return base
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} fileId
 * @param {'none' | 'viewport-fit' | 'limited'} support
 */
export async function persistMaterialShareHtmlScriptSupport(pool, fileId, support) {
  await pool.query(
    `UPDATE material_share_files SET html_script_support = $2, updated_at = NOW() WHERE id = $1`,
    [fileId, support],
  )
}

/**
 * @param {import('pg').Pool} pool
 * @param {object} fileRow
 * @param {number} [maxBytes]
 * @returns {Promise<'none' | 'viewport-fit' | 'limited'>}
 */
export async function computeAndPersistMaterialShareHtmlScriptSupport(pool, fileRow, maxBytes) {
  const settings = await loadMaterialShareSettings(pool)
  const readMax = maxBytes ?? settings.maxFileBytes
  try {
    const buf = await getMaterialShareObjectBuffer(fileRow.storage_key, { maxBytes: readMax })
    const support = analyzeMaterialShareHtmlScriptSupport(buf.toString('utf8'))
    await persistMaterialShareHtmlScriptSupport(pool, fileRow.id, support)
    return support
  } catch {
    await persistMaterialShareHtmlScriptSupport(pool, fileRow.id, 'limited')
    return 'limited'
  }
}

/**
 * Lazily backfill html_script_support for rows missing the column value (detail polling must stay DB-only).
 * @param {import('pg').Pool} pool
 * @param {object[]} files
 * @param {number} [maxBytes]
 */
export async function backfillMaterialShareHtmlScriptSupport(pool, files, maxBytes) {
  const out = []
  for (const file of files) {
    if (file.kind !== 'html' || file.html_script_support) {
      out.push(file)
      continue
    }
    const support = await computeAndPersistMaterialShareHtmlScriptSupport(pool, file, maxBytes)
    out.push({ ...file, html_script_support: support })
  }
  return out
}

/**
 * @param {import('express').Request} req
 * @param {object} row
 */
export function mapMaterialListItem(req, row, files = []) {
  const token = row.share_token
  const effectiveThumb = computeMaterialEffectiveThumb(row, files)
  return {
    id: String(row.id),
    title: row.title,
    description: row.description,
    isActive: Boolean(row.is_active),
    allowDownload: Boolean(row.allow_download),
    viewCount: Number(row.view_count) || 0,
    fileCount: Number(row.file_count) || 0,
    totalBytes: Number(row.total_bytes) || 0,
    coverThumbUrl: effectiveThumb.url,
    effectiveThumb: {
      fileId: effectiveThumb.fileId,
      status: effectiveThumb.status,
      url: effectiveThumb.url,
      isManual: effectiveThumb.isManual,
      error: effectiveThumb.error,
    },
    shareUrl: token ? buildMaterialSharePageUrl(req, token) : null,
    shareToken: token,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {import('express').Request} req
 */
export async function listMaterialShares(pool, userId, req) {
  const settings = await loadMaterialShareSettings(pool)
  const usage = await getUserUsage(pool, userId)
  const { rows } = await pool.query(
    `SELECT m.*, COUNT(f.id)::INT AS file_count
     FROM material_shares m
     LEFT JOIN material_share_files f ON f.material_id = m.id
     WHERE m.owner_user_id = $1 AND m.deleted_at IS NULL
     GROUP BY m.id
     ORDER BY m.updated_at DESC`,
    [userId],
  )
  const materialIds = rows.map((r) => Number(r.id)).filter((id) => id > 0)
  const filesByMaterial = new Map()
  if (materialIds.length > 0) {
    const { rows: fileRows } = await pool.query(
      `SELECT * FROM material_share_files WHERE material_id = ANY($1::BIGINT[])
       ORDER BY material_id, sort_order, id`,
      [materialIds],
    )
    for (const f of fileRows) {
      const mid = Number(f.material_id)
      if (!filesByMaterial.has(mid)) filesByMaterial.set(mid, [])
      filesByMaterial.get(mid).push(f)
    }
  }
  return {
    items: rows.map((row) => mapMaterialListItem(req, row, filesByMaterial.get(Number(row.id)) ?? [])),
    usage: {
      usedBytes: usage.usedBytes,
      quotaBytes: settings.perUserQuotaBytes,
      materialCount: usage.materialCount,
      maxMaterials: settings.maxMaterialsPerUser,
    },
    settings: settingsForClient(settings),
    featureEnabled: settings.enabled,
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ userId: string, gaId: number | null, title: string, description?: string, allowDownload?: boolean }} input
 */
export async function createMaterialShare(pool, input) {
  const settings = await loadMaterialShareSettings(pool)
  if (!settings.enabled) {
    throw Object.assign(new Error('자료 공유 기능이 비활성화되어 있습니다.'), { httpStatus: 403 })
  }
  const usage = await getUserUsage(pool, input.userId)
  if (usage.materialCount >= settings.maxMaterialsPerUser) {
    throw Object.assign(new Error('자료 개수 한도에 도달했습니다.'), { httpStatus: 400 })
  }
  const title = String(input.title ?? '').trim().slice(0, 100)
  if (!title) {
    throw Object.assign(new Error('제목을 입력해 주세요.'), { httpStatus: 400 })
  }
  const description = String(input.description ?? '').trim().slice(0, 1000)
  const allowDownload = Boolean(input.allowDownload)
  const token = generateMaterialShareToken()
  const { rows } = await pool.query(
    `INSERT INTO material_shares (
      owner_user_id, ga_id, share_token, title, description, allow_download
    ) VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *`,
    [input.userId, input.gaId, token, title, description, allowDownload],
  )
  return rows[0]
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 */
export async function getMaterialShareDetail(pool, userId, materialId) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const { rows: files } = await pool.query(
    `SELECT * FROM material_share_files
     WHERE material_id = $1 ORDER BY sort_order ASC, id ASC`,
    [materialId],
  )
  return { material, files }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {object} patch
 */
export async function patchMaterialShare(pool, userId, materialId, patch) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null

  let coverFileId = material.cover_file_id
  if (patch.coverFileId !== undefined) {
    if (patch.coverFileId == null || patch.coverFileId === '') {
      coverFileId = null
    } else {
      const fid = Number(patch.coverFileId)
      const { rows } = await pool.query(
        `SELECT * FROM material_share_files WHERE id = $1 AND material_id = $2`,
        [fid, materialId],
      )
      const file = rows[0]
      if (!file) {
        throw Object.assign(new Error('대표 이미지 파일을 찾을 수 없습니다.'), { httpStatus: 400 })
      }
      const okCover =
        file.kind === 'image' ||
        Boolean(file.thumb_storage_key)
      if (!okCover) {
        throw Object.assign(new Error('대표 이미지로 지정할 수 없는 파일입니다.'), { httpStatus: 400 })
      }
      coverFileId = fid
    }
  }

  const title =
    patch.title !== undefined ? String(patch.title ?? '').trim().slice(0, 100) : material.title
  if (!title) {
    throw Object.assign(new Error('제목을 입력해 주세요.'), { httpStatus: 400 })
  }
  const description =
    patch.description !== undefined
      ? String(patch.description ?? '').trim().slice(0, 1000)
      : material.description
  const isActive = patch.isActive !== undefined ? Boolean(patch.isActive) : material.is_active
  const allowDownload =
    patch.allowDownload !== undefined ? Boolean(patch.allowDownload) : material.allow_download

  const { rows } = await pool.query(
    `UPDATE material_shares SET
      title = $3,
      description = $4,
      is_active = $5,
      allow_download = $6,
      cover_file_id = $7,
      updated_at = NOW()
     WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL
     RETURNING *`,
  [
      materialId,
      userId,
      title,
      description,
      isActive,
      allowDownload,
      coverFileId,
    ],
  )
  return rows[0] ?? null
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 */
export async function deleteMaterialShare(pool, userId, materialId) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `SELECT * FROM material_shares
       WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL FOR UPDATE`,
      [materialId, userId],
    )
    const material = rows[0]
    if (!material) {
      await client.query('ROLLBACK')
      return null
    }
    const { rows: files } = await client.query(
      `SELECT storage_key, pdf_storage_key, thumb_storage_key FROM material_share_files WHERE material_id = $1`,
      [materialId],
    )
    await client.query(
      `UPDATE material_shares SET deleted_at = NOW(), updated_at = NOW(), is_active = FALSE
       WHERE id = $1`,
      [materialId],
    )
    await client.query('COMMIT')
    const keys = []
    for (const f of files) {
      keys.push(f.storage_key, f.pdf_storage_key, f.thumb_storage_key)
    }
    await deleteMaterialShareObjectsBestEffort(keys)
    return material
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {Array<{ path: string, originalname: string, size: number }>} uploads
 */
export async function addMaterialShareFiles(pool, userId, materialId, uploads) {
  const settings = await loadMaterialShareSettings(pool)
  if (!settings.enabled) {
    throw Object.assign(new Error('자료 공유 기능이 비활성화되어 있습니다.'), { httpStatus: 403 })
  }
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) {
    throw Object.assign(new Error('자료를 찾을 수 없습니다.'), { httpStatus: 404 })
  }

  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*)::INT AS c FROM material_share_files WHERE material_id = $1`,
    [materialId],
  )
  const existingCount = Number(countRows[0]?.c) || 0
  if (existingCount + uploads.length > settings.maxFilesPerMaterial) {
    throw Object.assign(new Error('자료당 파일 수 한도를 초과합니다.'), { httpStatus: 400 })
  }

  const usage = await getUserUsage(pool, userId)
  let addBytes = 0
  for (const u of uploads) addBytes += Number(u.size) || 0
  if (usage.usedBytes + addBytes > settings.perUserQuotaBytes) {
    throw Object.assign(new Error('저장 용량 한도를 초과합니다.'), { httpStatus: 400 })
  }

  const prepared = []
  for (const upload of uploads) {
    const diskPath = upload.path
    let buf
    try {
      buf = await readFile(diskPath)
    } finally {
      await unlink(diskPath).catch(() => {})
    }
    if (buf.length > settings.maxFileBytes) {
      throw Object.assign(new Error('파일 크기가 한도를 초과합니다.'), { httpStatus: 400 })
    }
    const originalName = normalizeMaterialShareOriginalName(upload.originalname)
    upload.originalname = originalName
    const ext = fileExtFromName(originalName)
    const classified = classifyUploadFile(ext, buf)
    if ('error' in classified) {
      throw Object.assign(new Error(classified.error), { httpStatus: 400 })
    }
    if (!isKindAllowedBySettings(classified.kind, settings.allowedTypes)) {
      throw Object.assign(new Error('허용되지 않는 파일 유형입니다.'), { httpStatus: 400 })
    }
    prepared.push({ upload, buf, classified, originalName })
  }

  const client = await pool.connect()
  const uploadedKeys = []
  const insertedFileIds = []
  let totalAdded = 0
  let sortOrder = existingCount

  try {
    await client.query('BEGIN')
    const createdRows = []

    for (const item of prepared) {
      const { buf, classified, originalName } = item
      const conversionStatus = classified.kind === 'office' ? 'pending' : 'none'
      const { rows: inserted } = await client.query(
        `INSERT INTO material_share_files (
          material_id, owner_user_id, kind, original_name, mime_type, ext, size_bytes,
          storage_key, sort_order, conversion_status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        RETURNING *`,
        [
          materialId,
          userId,
          classified.kind,
          originalName,
          classified.mimeType,
          classified.ext,
          buf.length,
          'pending',
          sortOrder,
          conversionStatus,
        ],
      )
      const fileRow = inserted[0]
      insertedFileIds.push(fileRow.id)
      sortOrder += 1

      const storageKey = buildMaterialShareObjectKey({
        ownerUserId: userId,
        materialId,
        fileId: fileRow.id,
        ext: classified.ext,
        variant: 'original',
      })
      await putMaterialShareObject(storageKey, buf, classified.mimeType)
      uploadedKeys.push(storageKey)

      let thumbKey = null
      let thumbStatus = 'none'
      let pageCount = null
      if (classified.kind === 'image' || classified.kind === 'pdf') {
        try {
          const thumbBuf = await buildMaterialShareThumb(buf, classified.mimeType)
          thumbKey = buildMaterialShareObjectKey({
            ownerUserId: userId,
            materialId,
            fileId: fileRow.id,
            variant: 'thumb.jpg',
          })
          await putMaterialShareObject(thumbKey, thumbBuf, 'image/jpeg')
          uploadedKeys.push(thumbKey)
          thumbStatus = 'done'
        } catch {
          thumbStatus = 'pending'
        }
        if (classified.kind === 'pdf') {
          try {
            pageCount = await countPdfPages(buf)
          } catch {
            pageCount = 1
          }
        } else {
          pageCount = 1
        }
      } else if (classified.kind === 'html') {
        thumbStatus = 'pending'
      }

      let htmlScriptSupport = null
      if (classified.kind === 'html') {
        htmlScriptSupport = analyzeMaterialShareHtmlScriptSupport(buf.toString('utf8'))
      }

      const { rows: updated } = await client.query(
        `UPDATE material_share_files SET
          storage_key = $2,
          thumb_storage_key = $3,
          page_count = $4,
          thumb_status = $5,
          html_script_support = COALESCE($6, html_script_support),
          thumb_updated_at = NOW(),
          updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [fileRow.id, storageKey, thumbKey, pageCount, thumbStatus, htmlScriptSupport],
      )
      totalAdded += buf.length
      createdRows.push(updated[0])
    }

    if (totalAdded > 0) {
      await client.query(
        `UPDATE material_shares SET total_bytes = total_bytes + $2, updated_at = NOW() WHERE id = $1`,
        [materialId, totalAdded],
      )
    }
    await client.query('COMMIT')
    return createdRows.map((row) => mapOwnerFileRow(row, materialId))
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    await deleteMaterialShareObjectsBestEffort(uploadedKeys)
    throw err
  } finally {
    client.release()
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {string[]} fileIds
 */
export async function reorderMaterialShareFiles(pool, userId, materialId, fileIds) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const ids = fileIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
  const { rows } = await pool.query(
    `SELECT id FROM material_share_files WHERE material_id = $1 ORDER BY id`,
    [materialId],
  )
  const existing = new Set(rows.map((r) => Number(r.id)))
  if (ids.length !== existing.size || ids.some((id) => !existing.has(id))) {
    throw Object.assign(new Error('파일 순서 목록이 올바르지 않습니다.'), { httpStatus: 400 })
  }
  for (let i = 0; i < ids.length; i += 1) {
    await pool.query(
      `UPDATE material_share_files SET sort_order = $3, updated_at = NOW() WHERE id = $1 AND material_id = $2`,
      [ids[i], materialId, i],
    )
  }
  return true
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {number} fileId
 */
export async function deleteMaterialShareFile(pool, userId, materialId, fileId) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const { rows } = await pool.query(
    `SELECT * FROM material_share_files WHERE id = $1 AND material_id = $2`,
    [fileId, materialId],
  )
  const file = rows[0]
  if (!file) return null
  await pool.query(`DELETE FROM material_share_files WHERE id = $1`, [fileId])
  await pool.query(
    `UPDATE material_shares SET
      total_bytes = GREATEST(0, total_bytes - $2),
      cover_file_id = CASE WHEN cover_file_id = $3 THEN NULL ELSE cover_file_id END,
      updated_at = NOW()
     WHERE id = $1`,
    [materialId, Number(file.size_bytes) || 0, fileId],
  )
  await deleteMaterialShareObjectsBestEffort([
    file.storage_key,
    file.pdf_storage_key,
    file.thumb_storage_key,
  ])
  return file
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {number} fileId
 */
export async function retryMaterialShareConversion(pool, userId, materialId, fileId) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const { rows } = await pool.query(
    `SELECT * FROM material_share_files WHERE id = $1 AND material_id = $2`,
    [fileId, materialId],
  )
  const file = rows[0]
  if (!file || file.kind !== 'office') {
    throw Object.assign(new Error('변환을 다시 시도할 수 없는 파일입니다.'), { httpStatus: 400 })
  }
  if (file.conversion_status !== 'failed') {
    throw Object.assign(new Error('실패한 변환만 다시 시도할 수 있습니다.'), { httpStatus: 400 })
  }
  const { rows: updated } = await pool.query(
    `UPDATE material_share_files SET
      conversion_status = 'pending',
      conversion_error = NULL,
      conversion_locked_at = NULL,
      conversion_attempts = 0,
      updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [fileId],
  )
  return updated[0]
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} token
 * @param {{ recordView?: boolean, req?: import('express').Request }} opts
 */
export async function resolvePublicMaterialShare(pool, tokenRaw, opts = {}) {
  const token = normalizeMaterialShareToken(tokenRaw)
  if (!token) return { status: 'not_found' }
  const settings = await loadMaterialShareSettings(pool)
  if (!settings.enabled) return { status: 'not_found' }

  const { rows } = await pool.query(
    `SELECT * FROM material_shares
     WHERE share_token = $1 AND deleted_at IS NULL AND is_active = TRUE`,
    [token],
  )
  const material = rows[0]
  if (!material) return { status: 'not_found' }

  if (opts.recordView && opts.req && shouldCountMaterialShareView(opts.req, token)) {
    await pool.query(`UPDATE material_shares SET view_count = view_count + 1 WHERE id = $1`, [
      material.id,
    ])
  }

  const { rows: files } = await pool.query(
    `SELECT id, kind, original_name, conversion_status, page_count, sort_order, thumb_storage_key, thumb_updated_at
     FROM material_share_files WHERE material_id = $1 ORDER BY sort_order, id`,
    [material.id],
  )

  return {
    status: 'ok',
    material,
    files,
    settings,
  }
}

/**
 * @param {object} file
 * @param {string} token
 */
export function toPublicFileItem(file, token) {
  const fileId = String(file.id)
  const base = `/api/public/material-shares/${encodeURIComponent(token)}`
  const viewUrl =
    file.kind === 'html' ? `${base}/html/${fileId}` : `${base}/files/${fileId}`
  let status = 'ready'
  if (file.kind === 'office') {
    if (file.conversion_status === 'failed') status = 'failed'
    else if (file.conversion_status !== 'done') status = 'pending'
  }
  const item = {
    id: fileId,
    kind: file.kind,
    name: file.original_name,
    viewUrl,
    status,
    pageCount: file.page_count != null ? Number(file.page_count) : null,
  }
  if (file.kind === 'office' && file.conversion_status === 'done') {
    item.pdfUrl = `${base}/files/${fileId}`
  } else if (file.kind === 'pdf') {
    item.pdfUrl = `${base}/files/${fileId}`
  }
  return item
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} token
 * @param {number} fileId
 */
export async function resolvePublicMaterialFile(pool, token, fileId) {
  const resolved = await resolvePublicMaterialShare(pool, token, {})
  if (resolved.status !== 'ok') return resolved
  const { rows } = await pool.query(
    `SELECT * FROM material_share_files WHERE id = $1 AND material_id = $2`,
    [fileId, resolved.material.id],
  )
  const file = rows[0]
  if (!file) return { status: 'not_found' }
  return { status: 'ok', material: resolved.material, file }
}

/**
 * @param {object} file
 */
export function pickPublicContentKey(file) {
  if (file.kind === 'office') {
    if (file.conversion_status !== 'done' || !file.pdf_storage_key) {
      return null
    }
    return { key: file.pdf_storage_key, mimeType: 'application/pdf', name: file.original_name }
  }
  if (file.kind === 'html') return null
  return { key: file.storage_key, mimeType: file.mime_type, name: file.original_name }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} token
 */
export async function resolveOgThumbFile(pool, token) {
  const resolved = await resolvePublicMaterialShare(pool, token, {})
  if (resolved.status !== 'ok') return null
  return pickEffectiveThumbFile(resolved.material, resolved.files)
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 */
export async function resolveOwnerCoverThumbFile(pool, userId, materialId) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const { rows: files } = await pool.query(
    `SELECT id, kind, thumb_storage_key, sort_order
     FROM material_share_files WHERE material_id = $1 ORDER BY sort_order, id`,
    [materialId],
  )
  return pickEffectiveThumbFile(material, files)
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {{ all?: boolean }} [opts]
 */
export async function regenerateMaterialShareThumbs(pool, userId, materialId, opts = {}) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const count = await enqueueMaterialShareThumbRegeneration(pool, materialId, {
    ...opts,
    all: opts.all ?? true,
  })
  return { enqueued: count }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {number} materialId
 * @param {number} fileId
 */
export async function regenerateMaterialShareFileThumb(pool, userId, materialId, fileId) {
  const material = await loadOwnedMaterialRow(pool, userId, materialId)
  if (!material) return null
  const ok = await enqueueSingleMaterialShareThumbRegeneration(pool, materialId, fileId)
  if (!ok) {
    throw Object.assign(new Error('썸네일을 만들 수 없는 파일입니다.'), { httpStatus: 400 })
  }
  return { ok: true }
}

/**
 * @param {import('pg').Pool} pool
 */
export async function adminEnqueueMaterialShareThumbBackfill(pool) {
  const enqueued = await runtimeEnqueueThumbBackfill(pool)
  return { enqueued }
}

export { pickEffectiveThumbFile, computeMaterialEffectiveThumb, mapFileThumbUiStatus }

/**
 * @param {import('express').Response} res
 * @param {import('express').Request} req
 * @param {object} opts
 */
export async function streamMaterialShareFileContent(res, req, opts) {
  const { key, fileName, mimeType, download, allowDownload } = opts
  applyPublicFileStreamHeaders(res, { download, allowDownload, fileName, mimeType })
  await pipeMaterialShareObjectToResponse(res, key, { rangeHeader: req.headers.range })
}

/** @internal 테스트·리뷰용 — users 테이블에 존재하는 컬럼만 참조 */
export const MATERIAL_SHARE_ADMIN_TOP_USERS_SQL = `
     SELECT u.id, u.name, u.username,
       COUNT(DISTINCT m.id)::INT AS materials,
       COALESCE(SUM(f.size_bytes), 0)::BIGINT AS bytes
     FROM material_shares m
     JOIN users u ON u.id = m.owner_user_id
     LEFT JOIN material_share_files f ON f.material_id = m.id
     WHERE m.deleted_at IS NULL
     GROUP BY u.id, u.name, u.username
     ORDER BY bytes DESC
     LIMIT 50`

/**
 * @param {import('pg').Pool} pool
 */
export async function getAdminMaterialShareUsage(pool) {
  const totals = await pool.query(
    `SELECT
       COUNT(DISTINCT m.id)::BIGINT AS materials,
       COUNT(f.id)::BIGINT AS files,
       COALESCE(SUM(f.size_bytes), 0)::BIGINT AS bytes,
       COUNT(*) FILTER (WHERE f.conversion_status = 'failed')::INT AS failed_conversions
     FROM material_shares m
     LEFT JOIN material_share_files f ON f.material_id = m.id
     WHERE m.deleted_at IS NULL`,
  )
  const row = totals.rows[0] ?? {}
  const top = await pool.query(MATERIAL_SHARE_ADMIN_TOP_USERS_SQL)
  return {
    totalMaterials: Number(row.materials) || 0,
    totalFiles: Number(row.files) || 0,
    totalBytes: Number(row.bytes) || 0,
    conversionFailedCount: Number(row.failed_conversions) || 0,
    topUsers: top.rows.map((r) => ({
      userId: r.id,
      name: maskName(r.name),
      username: maskUsername(r.username),
      materials: Number(r.materials) || 0,
      bytes: Number(r.bytes) || 0,
    })),
  }
}

function maskName(name) {
  const s = String(name ?? '').trim()
  if (s.length <= 1) return '*'
  if (s.length === 2) return `${s[0]}*`
  return `${s[0]}${'*'.repeat(Math.min(s.length - 2, 4))}${s[s.length - 1]}`
}

function maskUsername(username) {
  const s = String(username ?? '').trim()
  if (!s) return '***'
  if (s.length <= 1) return '*'
  if (s.length === 2) return `${s[0]}*`
  return `${s[0]}${'*'.repeat(Math.min(s.length - 2, 4))}${s[s.length - 1]}`
}

export function applyPublicFileStreamHeaders(res, { download, allowDownload, fileName, mimeType }) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'private, max-age=60')
  res.setHeader('Content-Type', mimeType)
  if (download && allowDownload) {
    res.setHeader('Content-Disposition', buildMaterialShareContentDisposition('attachment', fileName))
  } else {
    res.setHeader('Content-Disposition', buildMaterialShareContentDisposition('inline', fileName))
  }
}

export function mapMaterialDetailResponse(req, material, files) {
  const effectiveThumb = computeMaterialEffectiveThumb(material, files)
  return {
    id: String(material.id),
    title: material.title,
    description: material.description,
    isActive: Boolean(material.is_active),
    allowDownload: Boolean(material.allow_download),
    viewCount: Number(material.view_count) || 0,
    totalBytes: Number(material.total_bytes) || 0,
    coverFileId: material.cover_file_id != null ? String(material.cover_file_id) : null,
    effectiveThumb: {
      fileId: effectiveThumb.fileId,
      status: effectiveThumb.status,
      url: effectiveThumb.url,
      isManual: effectiveThumb.isManual,
      error: effectiveThumb.error,
    },
    shareUrl: buildMaterialSharePageUrl(req, material.share_token),
    shareToken: material.share_token,
    createdAt: material.created_at,
    updatedAt: material.updated_at,
    files: files.map((f) => mapOwnerFileRow(f, material.id)),
  }
}

/** public JSON must not leak storage keys or owner */
export function assertPublicPayloadSafe(payload) {
  const json = JSON.stringify(payload)
  if (/storage_key|pdf_storage_key|thumb_storage_key|owner_user_id/i.test(json)) {
    throw new Error('public payload leak')
  }
}