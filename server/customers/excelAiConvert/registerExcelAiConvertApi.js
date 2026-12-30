import multer from 'multer'

import { normalizeUploadedFileName } from '../../../shared/ai-assistant/customer-import/filenameEncoding.js'
import {
  convertCustomerExcelWithAi,
  EXCEL_AI_CONVERT_MAX_BYTES,
} from './convertService.js'
import {
  createExcelAiConvertJob,
  dismissExcelAiConvertJob,
  getCurrentExcelAiConvertJobForUser,
  getExcelAiConvertJobForUser,
  retryFailedExcelAiConvertJob,
} from './excelAiConvertJobs.js'
import { mapExcelAiConvertHttpError } from './excelAiConvertHttpError.js'

function createUploadMiddleware() {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: EXCEL_AI_CONVERT_MAX_BYTES },
  }).single('file')
}

const upload = createUploadMiddleware()
const MAX_UPLOAD_MB = Math.round(EXCEL_AI_CONVERT_MAX_BYTES / (1024 * 1024))

export { mapExcelAiConvertHttpError } from './excelAiConvertHttpError.js'

/**
 * @param {{ requireInsuranceFormUserId: Function, parseGaId: Function }} deps
 */
export function createExcelAiConvertAccessValidator(deps) {
  const { requireInsuranceFormUserId, parseGaId } = deps

  return function validateExcelAiConvertAccess(req, res) {
    const userId = requireInsuranceFormUserId(req, res)
    if (!userId) {
      return null
    }
    const role = String(req.user?.role ?? '')
    if (role === 'SUPER_ADMIN' || role === 'INSURER_MANAGER' || role === 'LOSS_ADJUSTER') {
      res.status(403).json({ message: '이 기능은 GA 설계사 계정에서만 사용할 수 있습니다.' })
      return null
    }
    if ((req.user?.customerAccess ?? 'own') === 'none') {
      res.status(403).json({ message: '고객 정보에 접근할 수 없는 계정입니다.' })
      return null
    }
    const gaId = parseGaId(req.user?.gaId)
    if (gaId == null) {
      res.status(400).json({ message: 'GA 컨텍스트가 없습니다.' })
      return null
    }
    return { userId, gaId }
  }
}

/**
 * @param {import('express').Router} apiRouter
 * @param {Function} requireAuth
 * @param {ReturnType<typeof createUploadMiddleware>} uploadMiddleware
 * @param {ReturnType<typeof createExcelAiConvertAccessValidator>} validateAccess
 */
export function registerExcelAiConvertApiPost(apiRouter, requireAuth, uploadMiddleware, validateAccess) {
  apiRouter.post('/customers/excel-ai-convert', requireAuth, (req, res) => {
    uploadMiddleware(req, res, async (uploadErr) => {
      try {
        if (uploadErr?.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            message: `파일 크기는 ${MAX_UPLOAD_MB}MB 이하여야 합니다.`,
          })
          return
        }
        if (uploadErr) {
          res.status(400).json({ message: '파일 업로드에 실패했습니다.' })
          return
        }
        if (!validateAccess(req, res)) {
          return
        }
        const file = req.file
        if (!file?.buffer?.length) {
          res.status(400).json({ message: '파일을 선택해 주세요.' })
          return
        }
        const originalFileName = normalizeUploadedFileName(file.originalname)
        const ext = String(originalFileName ?? '').toLowerCase()
        const allowed = ext.endsWith('.xlsx') || ext.endsWith('.xls') || ext.endsWith('.csv')
        if (!allowed) {
          res.status(400).json({ message: 'xlsx, xls, csv 파일만 업로드할 수 있습니다.' })
          return
        }

        const result = await convertCustomerExcelWithAi(file.buffer, {
          originalFileName,
          mimeType: file.mimetype,
        })
        console.log(
          `[excel-ai-convert] convertedRows=${result.summary.convertedRows} skipped=${result.summary.skippedRows} mode=${result.summary.mode}`,
        )
        res.json(result)
      } catch (error) {
        const mapped = mapExcelAiConvertHttpError(error)
        console.error('[excel-ai-convert] failed', error?.code ?? error?.message)
        res.status(mapped.status).json({ message: mapped.message })
      }
    })
  })
}

function registerExcelAiConvertJobsPost(apiRouter, requireAuth, uploadMiddleware, validateAccess) {
  apiRouter.post('/customers/excel-ai-convert/jobs', requireAuth, (req, res) => {
    uploadMiddleware(req, res, async (uploadErr) => {
      try {
        if (uploadErr?.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            message: `파일 크기는 ${MAX_UPLOAD_MB}MB 이하여야 합니다.`,
          })
          return
        }
        if (uploadErr) {
          res.status(400).json({ message: '파일 업로드에 실패했습니다.' })
          return
        }
        const access = validateAccess(req, res)
        if (!access) {
          return
        }
        const file = req.file
        if (!file?.buffer?.length) {
          res.status(400).json({ message: '파일을 선택해 주세요.' })
          return
        }
        const originalFileName = normalizeUploadedFileName(file.originalname)
        const ext = String(originalFileName ?? '').toLowerCase()
        const allowed = ext.endsWith('.xlsx') || ext.endsWith('.xls') || ext.endsWith('.csv')
        if (!allowed) {
          res.status(400).json({ message: 'xlsx, xls, csv 파일만 업로드할 수 있습니다.' })
          return
        }

        const created = await createExcelAiConvertJob({
          userId: access.userId,
          gaId: access.gaId,
          buffer: file.buffer,
          originalFileName,
          mimeType: file.mimetype,
        })
        res.status(202).json(created)
      } catch (error) {
        if (error?.code === 'TOO_MANY_RUNNING_JOBS' || error?.code === 'TOO_MANY_JOBS') {
          res.status(429).json({ message: error.message })
          return
        }
        const mapped = mapExcelAiConvertHttpError(error)
        console.error('[excel-ai-convert] job_create_failed', error?.code ?? error?.message)
        res.status(mapped.status).json({ message: mapped.message })
      }
    })
  })
}

function registerExcelAiConvertJobsGet(apiRouter, requireAuth, validateAccess) {
  apiRouter.get('/customers/excel-ai-convert/jobs/current', requireAuth, async (req, res) => {
    try {
      const access = validateAccess(req, res)
      if (!access) {
        return
      }
      const job = await getCurrentExcelAiConvertJobForUser(access)
      res.json({ job })
    } catch (error) {
      const mapped = mapExcelAiConvertHttpError(error)
      res.status(mapped.status).json({ message: mapped.message })
    }
  })

  apiRouter.get('/customers/excel-ai-convert/jobs/:jobId', requireAuth, async (req, res) => {
    try {
      const access = validateAccess(req, res)
      if (!access) {
        return
      }
      const job = await getExcelAiConvertJobForUser(req.params.jobId, access)
      if (!job) {
        res.status(404).json({ message: '작업을 찾을 수 없습니다.' })
        return
      }
      res.json(job)
    } catch (error) {
      const mapped = mapExcelAiConvertHttpError(error)
      res.status(mapped.status).json({ message: mapped.message })
    }
  })

  apiRouter.post('/customers/excel-ai-convert/jobs/:jobId/dismiss', requireAuth, async (req, res) => {
    try {
      const access = validateAccess(req, res)
      if (!access) {
        return
      }
      const ok = await dismissExcelAiConvertJob(req.params.jobId, access)
      if (!ok) {
        res.status(404).json({ message: '작업을 찾을 수 없습니다.' })
        return
      }
      res.json({ dismissed: true })
    } catch (error) {
      const mapped = mapExcelAiConvertHttpError(error)
      res.status(mapped.status).json({ message: mapped.message })
    }
  })

  apiRouter.post('/customers/excel-ai-convert/jobs/:jobId/retry-failed', requireAuth, async (req, res) => {
    try {
      const access = validateAccess(req, res)
      if (!access) {
        return
      }
      const job = await retryFailedExcelAiConvertJob(req.params.jobId, access)
      if (!job) {
        res.status(404).json({ message: '작업을 찾을 수 없습니다.' })
        return
      }
      res.json(job)
    } catch (error) {
      if (error?.code === 'INVALID_JOB_STATE') {
        res.status(400).json({ message: error.message })
        return
      }
      const mapped = mapExcelAiConvertHttpError(error)
      res.status(mapped.status).json({ message: mapped.message })
    }
  })
}

export function registerExcelAiConvertApi(apiRouter, ctx) {
  const { requireAuth, requireInsuranceFormUserId, parseGaId } = ctx
  const validateAccess = createExcelAiConvertAccessValidator({
    requireInsuranceFormUserId,
    parseGaId,
  })
  registerExcelAiConvertApiPost(apiRouter, requireAuth, upload, validateAccess)
  registerExcelAiConvertJobsPost(apiRouter, requireAuth, upload, validateAccess)
  registerExcelAiConvertJobsGet(apiRouter, requireAuth, validateAccess)
}