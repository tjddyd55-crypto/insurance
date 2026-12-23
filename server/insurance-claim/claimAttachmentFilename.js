import { normalizeUploadedFileName } from '../../shared/ai-assistant/customer-import/filenameEncoding.js'

/**
 * @param {unknown} raw multipart originalname from busboy/multer
 * @param {string | undefined} encoding value of X-ONEFC-Filename-Encoding
 */
export function normalizeMultipartClaimAttachmentName(raw, encoding) {
  if (encoding === 'uri-component') {
    try {
      return normalizeUploadedFileName(decodeURIComponent(String(raw ?? '')))
    } catch (error) {
      if (!(error instanceof URIError)) throw error
    }
  }
  return normalizeUploadedFileName(raw)
}