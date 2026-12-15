import { pipeline } from 'node:stream/promises'

import {
  consentGetBuffer,
  consentHeadObjectSize,
  consentOpenObjectStream,
  consentPutObject,
  isConsentR2Enabled,
  parseHttpByteRange,
  r2DeleteObject,
} from '../lib/consentStorage.js'

export const MATERIAL_SHARE_MAX_READ_BYTES = 100 * 1024 * 1024

export function assertMaterialShareR2Configured() {
  if (process.env.MATERIAL_SHARE_TEST_LOCAL_STORAGE === '1') {
    return
  }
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
 * @param {{ maxBytes?: number }} [options]
 * @returns {Promise<Buffer>}
 */
export async function getMaterialShareObjectBuffer(key, options = {}) {
  assertMaterialShareR2Configured()
  const maxBytes = options.maxBytes ?? MATERIAL_SHARE_MAX_READ_BYTES
  const buf = await consentGetBuffer(key, { maxBytes })
  if (!Buffer.isBuffer(buf) || buf.length < 1) {
    throw Object.assign(new Error('파일을 찾을 수 없습니다.'), { httpStatus: 404 })
  }
  return buf
}

/**
 * @param {import('express').Response} res
 * @param {string} key
 * @param {{ rangeHeader?: string | undefined }} [options]
 */
export async function pipeMaterialShareObjectToResponse(res, key, options = {}) {
  assertMaterialShareR2Configured()
  const rangeHeader = options.rangeHeader?.trim() || undefined
  let totalSize = await consentHeadObjectSize(key)
  if (totalSize == null) {
    throw Object.assign(new Error('파일을 찾을 수 없습니다.'), { httpStatus: 404 })
  }
  if (rangeHeader) {
    const parsed = parseHttpByteRange(rangeHeader, totalSize)
    if (!parsed) {
      res.status(416)
      res.setHeader('Content-Range', `bytes */${totalSize}`)
      res.end()
      return
    }
  }
  try {
    const opened = await consentOpenObjectStream(key, { range: rangeHeader })
    res.status(opened.statusCode)
    if (opened.contentRange) {
      res.setHeader('Content-Range', opened.contentRange)
    }
    if (opened.contentLength != null) {
      res.setHeader('Content-Length', String(opened.contentLength))
    } else if (!rangeHeader) {
      res.setHeader('Content-Length', String(totalSize))
    }
    res.setHeader('Accept-Ranges', 'bytes')
    await pipeline(opened.stream, res)
  } catch (err) {
    if (err?.code === 'INVALID_RANGE') {
      res.status(416)
      res.setHeader('Content-Range', `bytes */${totalSize}`)
      res.end()
      return
    }
    throw err
  }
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