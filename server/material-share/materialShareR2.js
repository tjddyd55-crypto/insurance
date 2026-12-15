import {
  consentGetBuffer,
  consentPutObject,
  isConsentR2Enabled,
  r2DeleteObject,
} from '../lib/consentStorage.js'

export function assertMaterialShareR2Configured() {
  if (!isConsentR2Enabled()) {
    throw Object.assign(new Error('파일 저장소가 구성되지 않았습니다.'), { httpStatus: 503 })
  }
}

/**
 * @param {string} key
 * @param {Buffer} body
 * @param {string} mimeType
 */
export async function putMaterialShareObject(key, body, mimeType) {
  assertMaterialShareR2Configured()
  await consentPutObject(key, body, mimeType)
}

/**
 * @param {string} key
 * @returns {Promise<Buffer>}
 */
export async function getMaterialShareObjectBuffer(key) {
  assertMaterialShareR2Configured()
  const buf = await consentGetBuffer(key)
  if (!Buffer.isBuffer(buf) || buf.length < 1) {
    throw Object.assign(new Error('파일을 찾을 수 없습니다.'), { httpStatus: 404 })
  }
  return buf
}

/**
 * @param {string[]} keys
 */
export async function deleteMaterialShareObjectsBestEffort(keys, log = console) {
  const unique = [...new Set(keys.map((k) => String(k ?? '').trim()).filter(Boolean))]
  for (const key of unique) {
    try {
      await r2DeleteObject(key)
    } catch (err) {
      log.warn?.('[material-share] r2 delete failed', {
        key: key.slice(0, 80),
        err: err instanceof Error ? err.message : String(err),
      })
    }
  }
}