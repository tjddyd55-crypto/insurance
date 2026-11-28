import multer from 'multer'

import { CUSTOMER_IMPORT_FILE_LIMITS } from '../../shared/ai-assistant/customer-import/constants.js'

export function createSingleAiFile(limits = {}) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { ...limits, fileSize: CUSTOMER_IMPORT_FILE_LIMITS.maxBytes },
  }).single('file')
}

export const singleAiFile = createSingleAiFile()
