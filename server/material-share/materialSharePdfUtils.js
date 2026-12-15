import { PDFDocument } from 'pdf-lib'

/**
 * @param {Buffer} buffer
 * @returns {Promise<number>}
 */
export async function countPdfPages(buffer) {
  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true })
  return doc.getPageCount()
}