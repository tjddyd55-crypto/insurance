const HEIC_MIMES = new Set(['image/heic', 'image/heif'])

/**
 * @param {Buffer} buffer
 * @returns {{ ok: true, contentType: string } | { ok: false, message: string }}
 */
export function validateClaimCaseAttachmentBytes(buffer) {
  if (!buffer?.length) {
    return { ok: false, message: '빈 파일은 첨부할 수 없습니다.' }
  }
  const head = buffer.subarray(0, Math.min(buffer.length, 16))
  if (head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) {
    return { ok: true, contentType: 'application/pdf' }
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { ok: true, contentType: 'image/jpeg' }
  }
  if (
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47
  ) {
    return { ok: true, contentType: 'image/png' }
  }
  if (head.length >= 12) {
    const riff = head.subarray(0, 4).toString('ascii')
    const webp = head.subarray(8, 12).toString('ascii')
    if (riff === 'RIFF' && webp === 'WEBP') {
      return { ok: true, contentType: 'image/webp' }
    }
  }
  // HEIC often starts with ftypheic / ftypmif1
  if (head.length >= 12) {
    const brand = head.subarray(4, 12).toString('ascii')
    if (/ftypheic|ftypheix|ftypmif1/i.test(brand) || brand.includes('heic')) {
      return {
        ok: false,
        message: 'HEIC 형식은 지원하지 않습니다. JPG로 변환한 뒤 다시 첨부해 주세요.',
      }
    }
  }
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) {
    return { ok: false, message: '지원하지 않는 파일 형식입니다. PDF, JPG, PNG, WEBP만 첨부할 수 있습니다.' }
  }
  return { ok: false, message: '지원하지 않는 파일 형식입니다. PDF, JPG, PNG, WEBP만 첨부할 수 있습니다.' }
}

/**
 * @param {string | undefined} mime
 */
export function isHeicMime(mime) {
  return HEIC_MIMES.has(String(mime ?? '').trim().toLowerCase())
}