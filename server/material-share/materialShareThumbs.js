import { createRequire } from 'node:module'
import path from 'node:path'

import sharp from 'sharp'

const require = createRequire(import.meta.url)
const PDFJS_ROOT = path.dirname(require.resolve('pdfjs-dist/package.json'))

export const MATERIAL_SHARE_THUMB_WIDTH = 1200
const MAX_RENDER_EDGE = 4096
const JPEG_QUALITY = 82

/** Node BinaryDataFactory는 `fs.readFile` 경로를 기대한다(file:// URL 아님). */
export function materialSharePdfjsAssetDir(folder) {
  return path.join(PDFJS_ROOT, folder) + path.sep
}

function viewportForTargetWidth(page, targetWidth) {
  const base = page.getViewport({ scale: 1 })
  let scale = targetWidth / base.width
  if (base.height * scale > MAX_RENDER_EDGE) scale = MAX_RENDER_EDGE / base.height
  if (base.width * scale > MAX_RENDER_EDGE) scale = MAX_RENDER_EDGE / base.width
  return page.getViewport({ scale })
}

/**
 * @param {Buffer} buffer
 * @param {number} targetWidth
 */
async function renderPdfThumbJpeg(buffer, targetWidth) {
  if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw Object.assign(new Error('PDF 파일 형식이 올바르지 않습니다.'), { httpStatus: 422 })
  }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf = await getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: materialSharePdfjsAssetDir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: materialSharePdfjsAssetDir('standard_fonts'),
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise
  try {
    const page = await pdf.getPage(1)
    const viewport = viewportForTargetWidth(page, targetWidth)
    const pixelWidth = Math.max(1, Math.round(viewport.width))
    const pixelHeight = Math.max(1, Math.round(viewport.height))
    const canvasAndContext = pdf.canvasFactory.create(pixelWidth, pixelHeight)
    try {
      await page.render({ canvasContext: canvasAndContext.context, viewport }).promise
      return canvasAndContext.canvas.toBuffer('image/jpeg', JPEG_QUALITY)
    } finally {
      page.cleanup()
      pdf.canvasFactory.destroy(canvasAndContext)
    }
  } finally {
    await pdf.destroy()
  }
}

/**
 * @param {Buffer} buffer
 * @param {string} mimeType
 */
export async function buildMaterialShareThumb(buffer, mimeType) {
  const mime = String(mimeType ?? '').toLowerCase().split(';')[0].trim()
  if (mime.startsWith('image/')) {
    return sharp(buffer)
      .rotate()
      .resize({ width: MATERIAL_SHARE_THUMB_WIDTH, withoutEnlargement: true, fit: 'inside' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer()
  }
  if (mime === 'application/pdf') {
    return renderPdfThumbJpeg(buffer, MATERIAL_SHARE_THUMB_WIDTH)
  }
  throw Object.assign(new Error('썸네일을 만들 수 없는 형식입니다.'), { httpStatus: 422 })
}