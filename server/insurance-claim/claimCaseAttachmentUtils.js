import { PDFDocument } from 'pdf-lib'

/**
 * @param {Buffer} buffer
 * @param {string} contentType
 */
export async function resolveAttachmentPageCount(buffer, contentType) {
  if (contentType === 'application/pdf') {
    try {
      const doc = await PDFDocument.load(buffer, { ignoreEncryption: true })
      return doc.getPageCount()
    } catch {
      return null
    }
  }
  if (contentType.startsWith('image/')) {
    return 1
  }
  return null
}