export function number(raw) {
  const normalized = String(raw ?? '')
    .replace(/[\s-]/g, '')
    .replace(/^\+82\(0\)/, '0')
    .replace(/^\+82/, '0')
  return /^(?:02\d{7,8}|0(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]|70)\d{7,8}|050\d{8,9})$/.test(
    normalized,
  )
    ? normalized
    : null
}