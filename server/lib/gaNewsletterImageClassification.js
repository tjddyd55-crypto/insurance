// 소식지의 원수사는 기존 연락처 master 중 생명/손해 보험사로 제한. 일반보험 연락처 전용 중복 행 제외.
export function selectNewsletterInsurerCandidates(rows, resolveCategory) {
  const seen = new Set()
  return rows.filter(row => {
    const code = String(row.company_code ?? '').trim()
    const name = String(row.name ?? '').trim()
    const category = resolveCategory(row.category, name)
    if (!code || !name || !['LIFE', 'NON_LIFE'].includes(category) || seen.has(code.toUpperCase())) return false
    seen.add(code.toUpperCase())
    return true
  })
}
export function resolveNewsletterImageClassification(output, options) {
  try {
    const code = JSON.parse(output).insurerCode
    return typeof code === 'string' && options.some(row => row.insurerCode === code) ? code : null
  } catch { return null }
}
export function isSupportedNewsletterImage(mime, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > 10 * 1024 * 1024) return false
  if (mime === 'image/jpeg') return buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255
  if (mime === 'image/png') return buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  if (mime === 'image/webp') return buffer.toString('ascii',0,4) === 'RIFF' && buffer.toString('ascii',8,12) === 'WEBP'
  if (mime === 'image/gif') return ['GIF87a','GIF89a'].includes(buffer.toString('ascii',0,6))
  return false
}
