import { createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'

async function loadPdfJs() {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return getDocument
}

/**
 * 페이지별 텍스트 위치·내용 요약 해시 (분리 도구와 무관한 콘텐츠 지문).
 * @param {Uint8Array} bytes
 */
export async function computeClaimPdfTextContentHashes(bytes) {
  const getDocument = await loadPdfJs()
  const pdfBytes = new Uint8Array(bytes)
  const loadingTask = getDocument({ data: pdfBytes, useSystemFonts: true, isEvalSupported: false })
  const pdf = await loadingTask.promise
  const hashes = []
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum)
    const textContent = await page.getTextContent()
    const parts = (textContent.items ?? [])
      .filter((item) => typeof item?.str === 'string')
      .map((item) => {
        const tr = item.transform ?? []
        const x = Math.round(Number(tr[4] ?? 0) * 10) / 10
        const y = Math.round(Number(tr[5] ?? 0) * 10) / 10
        return `${item.str}:${x}:${y}`
      })
    parts.sort()
    const digest = createHash('sha256').update(parts.join('|'), 'utf8').digest('hex')
    hashes.push(digest)
    page.cleanup()
  }
  await pdf.destroy()
  return hashes
}

/**
 * @param {Buffer | Uint8Array} buffer
 */
export async function buildClaimPdfDocumentFingerprint(buffer) {
  const bytes = new Uint8Array(buffer)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const pageCount = doc.getPageCount()
  const pages = doc.getPages().map((page, index) => {
    const { width, height } = page.getSize()
    const rotation = page.getRotation().angle
    return {
      index,
      widthPt: Math.round(width * 100) / 100,
      heightPt: Math.round(height * 100) / 100,
      rotation,
    }
  })
  let textContentHashes = []
  try {
    textContentHashes = await computeClaimPdfTextContentHashes(new Uint8Array(buffer))
  } catch {
    textContentHashes = pages.map(() => '')
  }
  const pagesWithHash = pages.map((meta, i) => ({
    ...meta,
    textContentHash: textContentHashes[i] ?? '',
  }))
  return {
    sha256,
    byteLength: bytes.byteLength,
    pageCount,
    pages: pagesWithHash,
  }
}

/**
 * 프리셋 sourcePdf 메타와 업로드 PDF 지문 비교.
 * @param {object} presetSource
 * @param {ReturnType<typeof buildClaimPdfDocumentFingerprint> extends Promise<infer R> ? R : never} uploaded
 */
export function compareClaimPdfFingerprints(presetSource, uploaded) {
  if (!presetSource || !uploaded) {
    return { ok: false, reasons: ['지문 정보가 없습니다.'] }
  }
  const reasons = []
  if (presetSource.splitPageCount != null && uploaded.pageCount !== presetSource.splitPageCount) {
    reasons.push(`페이지 수 불일치 (기대 ${presetSource.splitPageCount}, 실제 ${uploaded.pageCount})`)
  }
  const expectedPages = Array.isArray(presetSource.pages) ? presetSource.pages : []
  for (const exp of expectedPages) {
    const actual = uploaded.pages[exp.index]
    if (!actual) {
      reasons.push(`페이지 ${exp.index + 1} 누락`)
      continue
    }
    if (exp.widthPt != null && Math.abs(actual.widthPt - exp.widthPt) > 0.6) {
      reasons.push(`페이지 ${exp.index + 1} 너비 불일치`)
    }
    if (exp.heightPt != null && Math.abs(actual.heightPt - exp.heightPt) > 0.6) {
      reasons.push(`페이지 ${exp.index + 1} 높이 불일치`)
    }
    if (exp.textContentHash) {
      if (!actual.textContentHash) {
        reasons.push(`페이지 ${exp.index + 1} 텍스트 지문 계산 실패`)
      } else if (exp.textContentHash !== actual.textContentHash) {
        reasons.push(`페이지 ${exp.index + 1} 텍스트 지문 불일치`)
      }
    }
    if (exp.rotation != null && actual.rotation !== exp.rotation) {
      reasons.push(`페이지 ${exp.index + 1} 회전 불일치`)
    }
  }
  if (
    presetSource.originalSha256 &&
    presetSource.matchOriginalSha256 === true &&
    uploaded.sha256 !== presetSource.originalSha256
  ) {
    reasons.push('원본 SHA-256 불일치 (분리본 업로드는 페이지 지문으로 검증)')
  }
  return { ok: reasons.length === 0, reasons }
}