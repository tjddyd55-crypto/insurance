import { PDFDocument, degrees } from 'pdf-lib'
import sharp from 'sharp'
import {
  getPdfPageSizeForImage,
  isClaimRasterImageMime,
  normalizeClaimFileMime,
  normalizeImageForPdf,
} from '../lib/claimRequestFileBundle.js'

const IMAGE_MARGIN = 36

function normalizeRotation(rotation) {
  const n = Number(rotation ?? 0) % 360
  if (n < 0) return 360 + n
  return n
}

/**
 * @param {Buffer} bytes
 * @param {string} mime
 * @param {number} userRotation
 */
async function rasterForAttachmentPage(bytes, mime, userRotation) {
  let pipeline = sharp(bytes).rotate()
  const rot = normalizeRotation(userRotation)
  if (rot !== 0) {
    pipeline = pipeline.rotate(rot)
  }
  const keepPng = mime === 'image/png' || mime === 'image/webp'
  const output = keepPng
    ? await pipeline.png().toBuffer({ resolveWithObject: true })
    : await pipeline.jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true })
  return {
    buffer: output.data,
    width: output.info.width,
    height: output.info.height,
    mime: keepPng ? 'image/png' : 'image/jpeg',
  }
}

/**
 * @param {import('pdf-lib').PDFDocument} pdfDoc
 * @param {import('pdf-lib').PDFImage} image
 * @param {number} width
 * @param {number} height
 */
function addImagePage(pdfDoc, image, width, height) {
  const [pageW, pageH] = getPdfPageSizeForImage(width, height)
  const page = pdfDoc.addPage([pageW, pageH])
  const maxW = pageW - IMAGE_MARGIN * 2
  const maxH = pageH - IMAGE_MARGIN * 2
  const scale = Math.min(maxW / width, maxH / height, 1)
  const drawW = width * scale
  const drawH = height * scale
  const x = (pageW - drawW) / 2
  const y = (pageH - drawH) / 2
  page.drawImage(image, { x, y, width: drawW, height: drawH })
}

/**
 * case 첨부를 PDF 페이지로 변환(순서 유지).
 *
 * @param {object[]} attachments
 * @param {(attachment: object) => Promise<Buffer|null>} readBytes
 */
export async function buildAttachmentsPdfBuffer(attachments, readBytes) {
  const pdfDoc = await PDFDocument.create()
  let pageCount = 0
  /** @type {string[]} 읽기·변환 실패 파일명 — 임의 누락 없이 생성 실패로 처리한다. */
  const failed = []
  for (const item of attachments ?? []) {
    if (!item || typeof item !== 'object') continue
    const fileName = String(item.fileName ?? 'file')
    const mime = normalizeClaimFileMime(item.contentType, fileName)
    let bytes = null
    /* 저장소 일시 오류 대비 1회 재시도 — 그래도 실패하면 기존처럼 생성 실패로 처리(임의 누락 없음). */
    for (let attempt = 0; attempt < 2 && !bytes?.length; attempt += 1) {
      try {
        bytes = await readBytes(item)
      } catch {
        bytes = null
      }
    }
    if (!bytes?.length) {
      failed.push(fileName)
      continue
    }
    const rotation = Number(item.rotation ?? 0)

    if (isClaimRasterImageMime(mime) || mime === 'image/webp') {
      const normMime = mime === 'image/webp' ? 'image/png' : mime
      let normalized
      try {
        normalized = await rasterForAttachmentPage(bytes, normMime, rotation)
      } catch {
        failed.push(fileName)
        continue
      }
      const image =
        normalized.mime === 'image/png'
          ? await pdfDoc.embedPng(normalized.buffer)
          : await pdfDoc.embedJpg(normalized.buffer)
      addImagePage(pdfDoc, image, normalized.width, normalized.height)
      pageCount += 1
      continue
    }

    if (mime === 'application/pdf') {
      try {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
        const indices = src.getPageIndices()
        const copied = await pdfDoc.copyPages(src, indices)
        const rot = normalizeRotation(rotation)
        for (const page of copied) {
          if (rot !== 0) {
            page.setRotation(degrees((page.getRotation().angle + rot) % 360))
          }
          pdfDoc.addPage(page)
        }
        pageCount += copied.length
      } catch {
        failed.push(fileName)
      }
      continue
    }
    failed.push(fileName)
  }
  if (pageCount === 0) {
    return { buffer: null, pageCount: 0, failed }
  }
  const buffer = Buffer.from(await pdfDoc.save())
  return { buffer, pageCount, failed }
}