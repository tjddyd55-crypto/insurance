import { unlink } from 'node:fs/promises'
import os from 'node:os'

import multer from 'multer'

import {
  addMaterialShareFiles,
  assertPublicPayloadSafe,
  createMaterialShare,
  deleteMaterialShare,
  deleteMaterialShareFile,
  getAdminMaterialShareUsage,
  getMaterialShareDetail,
  listMaterialShares,
  loadOwnedMaterialRow,
  mapMaterialDetailResponse,
  mapMaterialListItem,
  patchMaterialShare,
  pickPublicContentKey,
  resolveMaterialShareOwner,
  resolveOwnerCoverThumbFile,
  resolvePublicMaterialFile,
  resolvePublicMaterialShare,
  retryMaterialShareConversion,
  regenerateMaterialShareThumbs,
  regenerateMaterialShareFileThumb,
  adminEnqueueMaterialShareThumbBackfill,
  streamMaterialShareFileContent,
  reorderMaterialShareFiles,
  backfillMaterialShareHtmlScriptSupport,
  MATERIAL_SHARE_HTML_CSP,
  toPublicFileItem,
} from './materialShareService.js'
import { prepareMaterialShareHtmlForView } from './materialShareHtmlView.js'
import { pickEffectiveThumbFile } from './materialShareEffectiveThumb.js'
import { buildMaterialShareOgFallbackJpeg, buildMaterialShareOgJpeg } from './materialShareOgImage.js'
import { getMaterialShareObjectBuffer, MATERIAL_SHARE_MAX_READ_BYTES } from './materialShareR2.js'
import { loadMaterialShareSettings, updateMaterialShareSettings, settingsForClient } from './materialShareSettings.js'
import { buildMaterialShareOgImageUrlForShare } from './materialSharePublicMeta.js'
import { normalizeMaterialShareToken } from './materialShareToken.js'
import { buildMaterialShareTempDiskFilename, normalizeMultipartMaterialName } from './materialShareFilename.js'

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool, requireAuth: Function, requireSuperAdmin: Function, handleDbError: Function }} ctx
 */
export function registerMaterialShareApi(apiRouter, ctx) {
  const { pool, requireAuth, requireSuperAdmin, handleDbError } = ctx

  function positiveId(value) {
    const id = Number(value)
    return Number.isInteger(id) && id > 0 ? id : null
  }

  function makeUpload(maxBytes) {
    const storage = multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, os.tmpdir()),
      filename: (req, file, cb) => {
        file.originalname = normalizeMultipartMaterialName(
          file.originalname,
          req.get('X-ONEFC-Filename-Encoding'),
        )
        cb(null, buildMaterialShareTempDiskFilename())
      },
    })
    return multer({
      storage,
      defParamCharset: 'utf8',
      limits: { fileSize: maxBytes, files: 20 },
    })
  }

  apiRouter.get('/material-shares', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const payload = await listMaterialShares(pool, owner.userId, req)
      res.json(payload)
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/material-shares', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const row = await createMaterialShare(pool, {
        userId: owner.userId,
        gaId: owner.gaId,
        title: req.body?.title,
        description: req.body?.description,
        allowDownload: req.body?.allowDownload,
      })
      res.status(201).json(mapMaterialListItem(req, { ...row, file_count: 0 }))
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/material-shares/:id', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      if (!materialId) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const detail = await getMaterialShareDetail(pool, owner.userId, materialId)
      if (!detail) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const settings = await loadMaterialShareSettings(pool)
      const files = await backfillMaterialShareHtmlScriptSupport(
        pool,
        detail.files,
        settings.maxFileBytes,
      )
      res.json(mapMaterialDetailResponse(req, detail.material, files))
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.patch('/material-shares/:id', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      if (!materialId) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const row = await patchMaterialShare(pool, owner.userId, materialId, {
        title: req.body?.title,
        description: req.body?.description,
        isActive: req.body?.isActive,
        allowDownload: req.body?.allowDownload,
        coverFileId: req.body?.coverFileId,
      })
      if (!row) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const detail = await getMaterialShareDetail(pool, owner.userId, materialId)
      const settings = await loadMaterialShareSettings(pool)
      const files = await backfillMaterialShareHtmlScriptSupport(
        pool,
        detail.files,
        settings.maxFileBytes,
      )
      res.json(mapMaterialDetailResponse(req, detail.material, files))
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.delete('/material-shares/:id', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      if (!materialId) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const deleted = await deleteMaterialShare(pool, owner.userId, materialId)
      if (!deleted) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      res.json({ ok: true })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/material-shares/:id/files', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      if (!materialId) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const material = await loadOwnedMaterialRow(pool, owner.userId, materialId)
      if (!material) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const settings = await loadMaterialShareSettings(pool)
      const upload = makeUpload(settings.maxFileBytes)
      upload.array('files', settings.maxFilesPerMaterial)(req, res, async (err) => {
        const tempPaths = (Array.isArray(req.files) ? req.files : []).map((f) => f.path)
        const cleanupTemps = async () => {
          for (const p of tempPaths) {
            await unlink(p).catch(() => {})
          }
        }
        if (err) {
          await cleanupTemps()
          const status = err instanceof multer.MulterError ? 400 : 500
          res.status(status).json({ message: err.message || '업로드에 실패했습니다.' })
          return
        }
        try {
          const files = Array.isArray(req.files) ? req.files : []
          if (!files.length) {
            await cleanupTemps()
            res.status(400).json({ message: '업로드할 파일을 선택해 주세요.' })
            return
          }
          const created = await addMaterialShareFiles(
            pool,
            owner.userId,
            materialId,
            files.map((f) => ({
              path: f.path,
              originalname: f.originalname,
              size: f.size,
            })),
          )
          res.status(201).json({ files: created })
        } catch (error) {
          await cleanupTemps()
          if (error?.httpStatus) {
            res.status(error.httpStatus).json({ message: error.message })
            return
          }
          handleDbError(error, req, res)
        }
      })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.patch('/material-shares/:id/files/order', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      const fileIds = req.body?.fileIds
      if (!materialId || !Array.isArray(fileIds)) {
        res.status(400).json({ message: '요청 형식이 올바르지 않습니다.' })
        return
      }
      const ok = await reorderMaterialShareFiles(pool, owner.userId, materialId, fileIds)
      if (!ok) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      res.json({ ok: true })
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.delete('/material-shares/:id/files/:fileId', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      const fileId = positiveId(req.params.fileId)
      if (!materialId || !fileId) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      const deleted = await deleteMaterialShareFile(pool, owner.userId, materialId, fileId)
      if (!deleted) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      res.json({ ok: true })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post(
    '/material-shares/:id/files/:fileId/retry-conversion',
    requireAuth,
    async (req, res) => {
      try {
        const owner = resolveMaterialShareOwner(req, res)
        if (!owner) return
        const materialId = positiveId(req.params.id)
        const fileId = positiveId(req.params.fileId)
        if (!materialId || !fileId) {
          res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
          return
        }
        const row = await retryMaterialShareConversion(pool, owner.userId, materialId, fileId)
        if (!row) {
          res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
          return
        }
        res.json({ ok: true })
      } catch (error) {
        if (error?.httpStatus) {
          res.status(error.httpStatus).json({ message: error.message })
          return
        }
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.post('/material-shares/:id/regenerate-thumbs', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      if (!materialId) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      const result = await regenerateMaterialShareThumbs(pool, owner.userId, materialId, {
        all: req.body?.all !== false,
      })
      if (!result) {
        res.status(404).json({ message: '자료를 찾을 수 없습니다.' })
        return
      }
      res.json(result)
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/material-shares/:id/files/:fileId/regenerate-thumb', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      const fileId = positiveId(req.params.fileId)
      if (!materialId || !fileId) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      const result = await regenerateMaterialShareFileThumb(pool, owner.userId, materialId, fileId)
      if (!result) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      res.json(result)
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/material-shares/:id/cover-thumb.jpg', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      if (!materialId) {
        res.status(404).end()
        return
      }
      const thumbFile = await resolveOwnerCoverThumbFile(pool, owner.userId, materialId)
      if (!thumbFile?.thumb_storage_key) {
        res.status(404).end()
        return
      }
      res.setHeader('Content-Type', 'image/jpeg')
      res.setHeader('Cache-Control', 'private, max-age=300')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      await streamMaterialShareFileContent(res, req, {
        key: thumbFile.thumb_storage_key,
        fileName: 'cover.jpg',
        mimeType: 'image/jpeg',
        download: false,
        allowDownload: false,
      })
    } catch {
      res.status(404).end()
    }
  })

  apiRouter.get('/material-shares/:id/files/:fileId/thumb.jpg', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      const fileId = positiveId(req.params.fileId)
      if (!materialId || !fileId) {
        res.status(404).end()
        return
      }
      const material = await loadOwnedMaterialRow(pool, owner.userId, materialId)
      if (!material) {
        res.status(404).end()
        return
      }
      const { rows } = await pool.query(
        `SELECT thumb_storage_key FROM material_share_files WHERE id = $1 AND material_id = $2`,
        [fileId, materialId],
      )
      const file = rows[0]
      if (!file?.thumb_storage_key) {
        res.status(404).end()
        return
      }
      res.setHeader('Content-Type', 'image/jpeg')
      res.setHeader('Cache-Control', 'private, max-age=300')
      await streamMaterialShareFileContent(res, req, {
        key: file.thumb_storage_key,
        fileName: 'thumb.jpg',
        mimeType: 'image/jpeg',
        download: false,
        allowDownload: false,
      })
    } catch {
      res.status(404).end()
    }
  })

  apiRouter.get('/material-shares/:id/files/:fileId/content', requireAuth, async (req, res) => {
    try {
      const owner = resolveMaterialShareOwner(req, res)
      if (!owner) return
      const materialId = positiveId(req.params.id)
      const fileId = positiveId(req.params.fileId)
      if (!materialId || !fileId) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      const material = await loadOwnedMaterialRow(pool, owner.userId, materialId)
      if (!material) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      const { rows } = await pool.query(
        `SELECT * FROM material_share_files WHERE id = $1 AND material_id = $2`,
        [fileId, materialId],
      )
      const file = rows[0]
      if (!file) {
        res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
        return
      }
      if (file.kind === 'html') {
        const buf = await getMaterialShareObjectBuffer(file.storage_key, {
          maxBytes: MATERIAL_SHARE_MAX_READ_BYTES,
        })
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Cache-Control', 'private, no-store')
        res.send(buf.toString('utf8'))
        return
      }
      const content = pickPublicContentKey(file)
      if (!content) {
        res.status(409).json({ message: '아직 열람할 수 없는 파일입니다.' })
        return
      }
      await streamMaterialShareFileContent(res, req, {
        key: content.key,
        fileName: content.name,
        mimeType: content.mimeType,
        download: false,
        allowDownload: false,
      })
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/admin/material-share/settings', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const settings = await loadMaterialShareSettings(pool)
      res.json(settingsForClient(settings))
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.put('/admin/material-share/settings', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const updatedBy = String(req.user?.id ?? 'admin')
      const body = req.body ?? {}
      const settings = await updateMaterialShareSettings(
        pool,
        {
          enabled: body.enabled,
          perUserQuotaBytes: body.perUserQuotaBytes,
          maxFileBytes: body.maxFileBytes,
          maxFilesPerMaterial: body.maxFilesPerMaterial,
          maxMaterialsPerUser: body.maxMaterialsPerUser,
          allowedTypes: body.allowedTypes,
        },
        updatedBy,
      )
      res.json(settingsForClient(settings))
    } catch (error) {
      if (error?.httpStatus) {
        res.status(error.httpStatus).json({ message: error.message })
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/admin/material-share/backfill-thumbs', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const result = await adminEnqueueMaterialShareThumbBackfill(pool)
      res.json(result)
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/admin/material-share/usage', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const usage = await getAdminMaterialShareUsage(pool)
      res.json(usage)
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/public/material-shares/:token', async (req, res) => {
    try {
      const resolved = await resolvePublicMaterialShare(pool, req.params.token, {
        recordView: true,
        req,
      })
      if (resolved.status !== 'ok') {
        res.status(404).json({ message: '공유 자료를 찾을 수 없습니다.' })
        return
      }
      const token = resolved.material.share_token
      const payload = {
        title: resolved.material.title,
        description: resolved.material.description,
        allowDownload: Boolean(resolved.material.allow_download),
        items: resolved.files.map((f) => toPublicFileItem(f, token)),
        ogImageUrl: buildMaterialShareOgImageUrlForShare(req, resolved.material, resolved.files),
      }
      assertPublicPayloadSafe(payload)
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
      res.json(payload)
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/public/material-shares/:token/files/:fileId', async (req, res) => {
    try {
      const fileId = positiveId(req.params.fileId)
      if (!fileId) {
        res.status(404).send('Not found')
        return
      }
      const resolved = await resolvePublicMaterialFile(pool, req.params.token, fileId)
      if (resolved.status !== 'ok') {
        res.status(404).send('Not found')
        return
      }
      const content = pickPublicContentKey(resolved.file)
      if (!content) {
        res.status(409).send('Not ready')
        return
      }
      const download = String(req.query.download ?? '') === '1'
      await streamMaterialShareFileContent(res, req, {
        key: content.key,
        fileName: content.name,
        mimeType: content.mimeType,
        download,
        allowDownload: Boolean(resolved.material.allow_download),
      })
    } catch (error) {
      if (error?.httpStatus === 404) {
        res.status(404).send('Not found')
        return
      }
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/public/material-shares/:token/html/:fileId', async (req, res) => {
    try {
      const fileId = positiveId(req.params.fileId)
      if (!fileId) {
        res.status(404).send('Not found')
        return
      }
      const resolved = await resolvePublicMaterialFile(pool, req.params.token, fileId)
      if (resolved.status !== 'ok' || resolved.file.kind !== 'html') {
        res.status(404).send('Not found')
        return
      }
      const settings = await loadMaterialShareSettings(pool)
      const buf = await getMaterialShareObjectBuffer(resolved.file.storage_key, {
        maxBytes: settings.maxFileBytes,
      })
      const prepared = prepareMaterialShareHtmlForView(buf.toString('utf8'))
      res.status(200)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Content-Security-Policy', MATERIAL_SHARE_HTML_CSP)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cache-Control', 'no-store')
      res.removeHeader('Set-Cookie')
      res.send(prepared.html)
    } catch (error) {
      res.status(404).send('Not found')
    }
  })

  apiRouter.get('/public/material-shares/:token/og.jpg', async (req, res) => {
    const sendOgJpeg = (buf) => {
      res.setHeader('Content-Type', 'image/jpeg')
      res.setHeader('Cache-Control', 'public, max-age=600')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.send(buf)
    }

    try {
      const token = normalizeMaterialShareToken(req.params.token)
      if (!token) {
        res.status(404).end()
        return
      }
      const resolved = await resolvePublicMaterialShare(pool, token, {})
      if (resolved.status !== 'ok') {
        res.status(404).end()
        return
      }
      const thumbFile = pickEffectiveThumbFile(resolved.material, resolved.files)
      if (thumbFile?.thumb_storage_key) {
        try {
          const settings = await loadMaterialShareSettings(pool)
          const thumbBuf = await getMaterialShareObjectBuffer(thumbFile.thumb_storage_key, {
            maxBytes: settings.maxFileBytes,
          })
          const ogBuf = await buildMaterialShareOgJpeg(thumbBuf)
          sendOgJpeg(ogBuf)
          return
        } catch {
          // thumb read/convert 실패 시 브랜드 폴백
        }
      }
      sendOgJpeg(await buildMaterialShareOgFallbackJpeg())
    } catch {
      res.status(404).end()
    }
  })

}