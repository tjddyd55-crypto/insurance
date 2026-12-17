/**
 * 업로드 파일명 UTF-8 정규화 (busboy latin1 기본값 보정 포함).
 */

/**
 * latin1로 잘못 디코딩된 UTF-8 파일명인지 엄격 판별.
 * @param {unknown} raw
 */
export function isLatin1MojibakeUtf8String(raw) {
  const s = String(raw ?? '')
  if (!s) return false

  let hasNonAscii = false
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0
    if (cp > 0xff) return false
    if (cp > 0x7f) hasNonAscii = true
  }
  if (!hasNonAscii) return false

  const utf8 = Buffer.from(s, 'latin1').toString('utf8')
  if (utf8.includes('\uFFFD')) return false
  const roundTrip = Buffer.from(utf8, 'utf8').toString('latin1')
  return roundTrip === s
}

/**
 * @param {unknown} raw
 */
export function repairLatin1MojibakeFilename(raw) {
  const s = String(raw ?? '')
  if (!isLatin1MojibakeUtf8String(s)) return s
  return Buffer.from(s, 'latin1').toString('utf8')
}

/**
 * @param {string} s
 * @param {number} maxCodePoints
 */
export function truncateByCodePoints(s, maxCodePoints) {
  const str = String(s ?? '')
  if (maxCodePoints <= 0) return ''
  let count = 0
  let out = ''
  for (const ch of str) {
    if (count >= maxCodePoints) break
    out += ch
    count += 1
  }
  return out
}

/**
 * @param {unknown} raw
 */
export function normalizeMaterialShareOriginalName(raw) {
  let name = repairLatin1MojibakeFilename(String(raw ?? '').trim() || 'file')
  name = name.normalize('NFC')
  name = name.replace(/[\x00-\x1f\x7f]/g, '')
  name = name.replace(/[/\\]/g, '_')
  return truncateByCodePoints(name, 255)
}

/**
 * 디스크 temp 경로용 ASCII 전용 이름 (원본명은 DB/API에만 저장).
 */
export function buildMaterialShareTempDiskFilename() {
  return `ms-up-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.bin`
}

/**
 * material-share 전용 Content-Disposition (RFC 5987, 세미콜론·따옴표·BMP 외 문자).
 * @param {'inline' | 'attachment'} disposition
 * @param {unknown} displayNameRaw
 */
export function buildMaterialShareContentDisposition(disposition, displayNameRaw) {
  const kind = disposition === 'attachment' ? 'attachment' : 'inline'
  const name = truncateByCodePoints(String(displayNameRaw ?? '').trim() || 'file', 255)
  const ascii =
    name
      .replace(/["\r\n\\;]/g, '_')
      .replace(/[^\x20-\x7E]/g, '_')
      .trim()
      .slice(0, 200) || 'file'
  const star = encodeURIComponent(name)
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${star}`
}
// React Native encodes multipart filenames with encodeURIComponent. Decode once,
// before sanitizing and truncating. Web filenames can contain literal % escapes.
export function normalizeMultipartMaterialName(raw, encoding) {
  if (encoding === 'uri-component') {
    try {
      return normalizeMaterialShareOriginalName(decodeURIComponent(raw))
    } catch (error) {
      if (!(error instanceof URIError)) throw error
    }
  }
  return normalizeMaterialShareOriginalName(raw)
}
