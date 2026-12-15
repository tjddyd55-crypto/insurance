import { randomBytes } from 'node:crypto'

/** @returns {string} 128-bit base64url, 생성 후 불변 */
export function generateMaterialShareToken() {
  return randomBytes(16).toString('base64url')
}

/**
 * @param {unknown} value
 */
export function normalizeMaterialShareToken(value) {
  const token = String(value ?? '').trim()
  if (!token || token.length > 128 || !/^[A-Za-z0-9_-]+$/.test(token)) return null
  return token
}