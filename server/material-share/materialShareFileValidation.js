const OFFICE_EXT = new Set(['doc', 'docx', 'ppt', 'pptx'])
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp'])
const PDF_EXT = new Set(['pdf'])
const HTML_EXT = new Set(['html', 'htm'])

const REJECTED_EXT = new Set([
  'svg',
  'gif',
  'exe',
  'docm',
  'pptm',
  'xlsm',
  'xls',
  'xlsx',
  'js',
  'zip',
  'rar',
])

/**
 * @param {string} name
 */
export function fileExtFromName(name) {
  const base = String(name ?? '').trim()
  const idx = base.lastIndexOf('.')
  if (idx < 1) return ''
  return base.slice(idx + 1).toLowerCase()
}

/**
 * @param {Buffer} buf
 */
function hasNulByte(buf) {
  return buf.includes(0)
}

/**
 * @param {Buffer} buf
 */
export function sniffJpeg(buf) {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
}

/**
 * @param {Buffer} buf
 */
export function sniffPng(buf) {
  return buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
}

/**
 * @param {Buffer} buf
 */
export function sniffWebp(buf) {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
}

/**
 * @param {Buffer} buf
 */
export function sniffPdf(buf) {
  return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-'
}

/**
 * @param {Buffer} buf
 */
export function sniffOle(buf) {
  return (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
  )
}

/**
 * @param {Buffer} buf
 */
export function sniffZipOffice(buf) {
  if (buf.length < 30) return false
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return false
  const head = buf.subarray(0, Math.min(buf.length, 8000)).toString('binary')
  if (!head.includes('[Content_Types].xml')) return false
  return /word\//.test(head) || /ppt\//.test(head)
}

/**
 * @param {string} ext
 * @param {Buffer} buf
 * @returns {{ kind: 'image' | 'pdf' | 'office' | 'html', ext: string, mimeType: string } | { error: string }}
 */
export function classifyUploadFile(extRaw, buf) {
  const ext = String(extRaw ?? '').toLowerCase().replace(/^\./, '')
  if (!ext || REJECTED_EXT.has(ext)) {
    return { error: '허용되지 않는 파일 형식입니다.' }
  }
  if (!Buffer.isBuffer(buf) || buf.length < 1) {
    return { error: '파일이 비어 있습니다.' }
  }

  if (IMAGE_EXT.has(ext)) {
    const ok =
      (ext === 'jpg' || ext === 'jpeg' ? sniffJpeg(buf) : false) ||
      (ext === 'png' ? sniffPng(buf) : false) ||
      (ext === 'webp' ? sniffWebp(buf) : false)
    if (!ok) return { error: '이미지 파일 형식을 확인할 수 없습니다.' }
    const mime =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    return { kind: 'image', ext, mimeType: mime }
  }

  if (PDF_EXT.has(ext)) {
    if (!sniffPdf(buf)) return { error: 'PDF 파일 형식을 확인할 수 없습니다.' }
    return { kind: 'pdf', ext: 'pdf', mimeType: 'application/pdf' }
  }

  if (OFFICE_EXT.has(ext)) {
    const zipOk = ext.endsWith('x') ? sniffZipOffice(buf) : sniffOle(buf)
    if (!zipOk) return { error: '문서 파일 형식을 확인할 수 없습니다.' }
    const mime =
      ext === 'doc'
        ? 'application/msword'
        : ext === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : ext === 'ppt'
            ? 'application/vnd.ms-powerpoint'
            : 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    return { kind: 'office', ext, mimeType: mime }
  }

  if (HTML_EXT.has(ext)) {
    if (hasNulByte(buf)) return { error: 'HTML 파일에 바이너리 데이터가 포함되어 있습니다.' }
    return { kind: 'html', ext, mimeType: 'text/html; charset=utf-8' }
  }

  return { error: '허용되지 않는 파일 형식입니다.' }
}

/**
 * @param {string} kind
 * @param {string[]} allowedTypes
 */
export function isKindAllowedBySettings(kind, allowedTypes) {
  const list = Array.isArray(allowedTypes) ? allowedTypes : []
  return list.includes(kind)
}