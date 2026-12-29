import multer from 'multer'

import { normalizeUploadedFileName } from '../../../shared/ai-assistant/customer-import/filenameEncoding.js'
import {
  convertCustomerExcelWithAi,
  EXCEL_AI_CONVERT_MAX_BYTES,
  mapOpenAiDisabledError,
} from './convertService.js'

function createUploadMiddleware() {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: EXCEL_AI_CONVERT_MAX_BYTES },
  }).single('file')
}

const upload = createUploadMiddleware()

const CLIENT_ERROR_CODES = new Set([
  'INVALID_FILE_TYPE',
  'EMPTY_FILE',
  'UNREADABLE_FILE',
  'ROW_LIMIT',
  'NO_DATA',
  'UNSTRUCTURED_ROW_LIMIT',
  'UNSTRUCTURED_TIME_LIMIT',
])

export function mapExcelAiConvertHttpError(error) {
  const openAi = mapOpenAiDisabledError(error)
  if (openAi) {
    return openAi
  }
  const code = String(error?.code ?? '')
  if (code === 'MALFORMED_FILE' || code === 'UNREADABLE_FILE') {
    return { status: 400, message: '엑셀 파일을 읽을 수 없습니다.' }
  }
  if (CLIENT_ERROR_CODES.has(code)) {
    return {
      status: Number(error?.status) || 400,
      message: typeof error?.message === 'string' ? error.message : '요청을 처리할 수 없습니다.',
    }
  }
  return { status: 500, message: '엑셀 변환에 실패했습니다. 잠시 후 다시 시도해 주세요.' }
}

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
            message: '파일 크기는 10MB 이하여야 합니다.',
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

/**
 * @param {import('express').Router} apiRouter
 * @param {{ requireAuth: Function, requireInsuranceFormUserId: Function, parseGaId: Function }} ctx
 */
export function registerExcelAiConvertApi(apiRouter, ctx) {
  const { requireAuth, requireInsuranceFormUserId, parseGaId } = ctx
  const validateAccess = createExcelAiConvertAccessValidator({
    requireInsuranceFormUserId,
    parseGaId,
  })
  registerExcelAiConvertApiPost(apiRouter, requireAuth, upload, validateAccess)
}