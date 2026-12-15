import { createReadStream } from 'node:fs'
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const LOCAL_ROOT = path.join(process.cwd(), 'server-data', 'consent-storage')

function r2Credentials() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim()
  const endpoint =
    process.env.R2_ENDPOINT?.trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')
  const bucket =
    process.env.R2_BUCKET_NAME?.trim() ||
    process.env.R2_BUCKET?.trim() ||
    'platform-assets'
  const accessKey = process.env.R2_ACCESS_KEY_ID?.trim() || process.env.R2_ACCESS_KEY?.trim()
  const secretKey =
    process.env.R2_SECRET_ACCESS_KEY?.trim() || process.env.R2_SECRET_KEY?.trim()
  // presign·R2 전용 코드는 endpoint/key/secret/bucket이 모두 있어야 함.
  if (!endpoint || !accessKey || !secretKey || !bucket) {
    return null
  }
  return { accountId, bucket, accessKey, secret: secretKey, endpoint }
}

let s3Client = null
function getS3() {
  if (s3Client) {
    return s3Client
  }
  const c = r2Credentials()
  if (!c) {
    // throw 대신 null: R2 미설정 시 동의서 등은 로컬 디스크로 동작
    return null
  }
  s3Client = new S3Client({
    region: 'auto',
    endpoint: c.endpoint,
    credentials: {
      accessKeyId: c.accessKey,
      secretAccessKey: c.secret,
    },
  })
  return s3Client
}

/**
 * @param {string | undefined | null} value
 */
function maskR2CredentialForLog(value) {
  const raw = String(value ?? '').trim()
  if (!raw) {
    return raw
  }
  if (raw.length <= 4) {
    return '****'
  }
  return `${raw.slice(0, 2)}****${raw.slice(-2)}`
}

/**
 * R2 미구성(503) 원인 분기용. 하나라도 undefined/빈 값이면 환경변수, 모두 있으면 init·SDK·네트워크 측을 의심.
 */
export function logR2EnvDiagnosticCheck() {
  console.log('R2 ENV CHECK', {
    accountId: process.env.R2_ACCOUNT_ID,
    endpoint: process.env.R2_ENDPOINT,
    accessKey: maskR2CredentialForLog(process.env.R2_ACCESS_KEY_ID ?? process.env.R2_ACCESS_KEY),
    secretKey: maskR2CredentialForLog(process.env.R2_SECRET_ACCESS_KEY ?? process.env.R2_SECRET_KEY),
    bucket: process.env.R2_BUCKET_NAME ?? process.env.R2_BUCKET,
    configured: Boolean(r2Credentials()),
  })
}

export function isConsentR2Enabled() {
  return Boolean(getS3() && r2Credentials())
}

/** @param {Buffer} body */
/**
 * R2 객체 삭제 (lifecycle / orphan 정리). 로컬 스토리지 모드에서는 파일 삭제 생략.
 * @param {string} key
 * @returns {Promise<boolean>} R2에서 삭제 시도했으면 true
 */
export async function r2DeleteObject(key) {
  const c = r2Credentials()
  const client = getS3()
  if (!client || !c) {
    return false
  }
  await client.send(
    new DeleteObjectCommand({
      Bucket: c.bucket,
      Key: key,
    }),
  )
  return true
}

/**
 * S3/R2 삭제 오류가 "객체 없음"인지 (멱등 삭제용).
 * @param {unknown} err
 */
export function isR2ObjectNotFoundError(err) {
  const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : ''
  const code = err && typeof err === 'object' && 'Code' in err ? String(err.Code) : ''
  const status =
    err && typeof err === 'object' && err != null && '$metadata' in err
      ? /** @type {{ $metadata?: { httpStatusCode?: number } }} */ (err).$metadata?.httpStatusCode
      : undefined
  return (
    name === 'NotFound' ||
    name === 'NoSuchKey' ||
    code === 'NoSuchKey' ||
    status === 404
  )
}

/**
 * 스토리지 객체 삭제: R2면 API 호출(없으면 성공), 로컬 모드면 파일 삭제(없으면 성공).
 * DB 삭제 전에 호출 — 실패 시 호출측에서 DB 변경을 하지 않는다.
 * @param {string} key
 */
/**
 * 단일 객체 존재 여부(버킷 전체 목록 없음). orphan 정리 등에 사용.
 * @param {string} key
 * @returns {Promise<boolean>}
 */
export async function r2StorageObjectExists(key) {
  const k = key != null ? String(key).trim() : ''
  if (!k) {
    return false
  }
  const c = r2Credentials()
  const client = getS3()
  if (!client || !c) {
    const full = path.join(LOCAL_ROOT, k)
    try {
      await readFile(full)
      return true
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
        return false
      }
      throw e
    }
  }
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: c.bucket,
        Key: k,
      }),
    )
    return true
  } catch (e) {
    if (isR2ObjectNotFoundError(e)) {
      return false
    }
    throw e
  }
}

export async function r2DeleteStorageObjectOrThrow(key) {
  const k = key != null ? String(key).trim() : ''
  if (!k) {
    return
  }
  const c = r2Credentials()
  const client = getS3()
  if (!client || !c) {
    const full = path.join(LOCAL_ROOT, k)
    try {
      await unlink(full)
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
        return
      }
      throw e
    }
    return
  }
  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: c.bucket,
        Key: k,
      }),
    )
  } catch (e) {
    if (isR2ObjectNotFoundError(e)) {
      return
    }
    throw e
  }
}

export async function consentPutObject(key, body, contentType = 'application/octet-stream') {
  const c = r2Credentials()
  const client = getS3()
  if (client && c) {
    await client.send(
      new PutObjectCommand({
        Bucket: c.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    )
    return
  }
  const full = path.join(LOCAL_ROOT, key)
  await mkdir(path.dirname(full), { recursive: true })
  await writeFile(full, body)
}

/**
 * 원수사 소식 첨부와 동일한 Cache-Control 을 쓰는 서버측 PUT (PDF→이미지 변환 후 업로드 등).
 * @param {string} key
 * @param {Buffer} body
 * @param {string} contentType
 */
export async function consentPutInsurerAttachment(key, body, contentType) {
  const c = r2Credentials()
  const client = getS3()
  const cacheControl = getR2InsurerAttachmentsCacheControl()
  if (client && c) {
    /** @type {import('@aws-sdk/client-s3').PutObjectCommandInput} */
    const input = {
      Bucket: c.bucket,
      Key: key,
      Body: body,
      ContentType: contentType || 'application/octet-stream',
    }
    if (cacheControl) {
      input.CacheControl = cacheControl
    }
    await client.send(new PutObjectCommand(input))
    return
  }
  await consentPutObject(key, body, contentType)
}

/**
 * 생략하거나 빈 options면 main과 같다. 크기 상한도 타임아웃도 없다.
 * 모바일 명함·OG 미디어 읽기만 maxBytes / timeoutMs를 넘긴다.
 * @param {{ timeoutMs?: number, maxBytes?: number } | null | undefined} [options]
 */
export function resolveConsentGetBufferLimits(options) {
  const timeoutRaw = options?.timeoutMs
  const maxRaw = options?.maxBytes
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : 0
  const maxBytes = Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : 0
  return { timeoutMs, maxBytes }
}

/**
 * @param {string} key
 * @param {{ timeoutMs?: number, maxBytes?: number }} [options]
 */
export async function consentGetBuffer(key, options) {
  const { timeoutMs, maxBytes } = resolveConsentGetBufferLimits(options)

  const readTask = async () => {
    const c = r2Credentials()
    const client = getS3()
    if (client && c) {
      const out = await client.send(
        new GetObjectCommand({
          Bucket: c.bucket,
          Key: key,
        }),
      )
      const chunks = []
      if (maxBytes > 0) {
        let total = 0
        for await (const chunk of out.Body) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          total += buf.length
          if (total > maxBytes) {
            throw new Error(`R2 object exceeds maxBytes (${maxBytes})`)
          }
          chunks.push(buf)
        }
      } else {
        for await (const chunk of out.Body) {
          chunks.push(chunk)
        }
      }
      return Buffer.concat(chunks)
    }
    const full = path.join(LOCAL_ROOT, key)
    const body = await readFile(full)
    if (maxBytes > 0 && body.length > maxBytes) {
      throw new Error(`Local object exceeds maxBytes (${maxBytes})`)
    }
    return body
  }

  if (timeoutMs > 0) {
    const { promiseWithTimeout } = await import('./promiseWithTimeout.js')
    return promiseWithTimeout(readTask(), timeoutMs, 'consentGetBuffer')
  }
  return readTask()
}

/**
 * 객체 크기(bytes). 없으면 null.
 * @param {string} key
 */
export async function consentHeadObjectSize(key) {
  const c = r2Credentials()
  const client = getS3()
  if (client && c) {
    const out = await client.send(
      new HeadObjectCommand({
        Bucket: c.bucket,
        Key: key,
      }),
    )
    const len = out.ContentLength
    return typeof len === 'number' && len >= 0 ? len : null
  }
  const full = path.join(LOCAL_ROOT, key)
  try {
    const st = await stat(full)
    return st.size
  } catch {
    return null
  }
}

/**
 * 스트리밍 GET (Range 지원). R2 Body 또는 로컬 ReadStream.
 * @param {string} key
 * @param {{ range?: string }} [options]
 * @returns {Promise<{ stream: import('stream').Readable, statusCode: number, contentLength?: number, contentRange?: string, contentType?: string, totalSize?: number }>}
 */
export async function consentOpenObjectStream(key, options = {}) {
  const range = options.range?.trim() || undefined
  const c = r2Credentials()
  const client = getS3()
  if (client && c) {
    const out = await client.send(
      new GetObjectCommand({
        Bucket: c.bucket,
        Key: key,
        ...(range ? { Range: range } : {}),
      }),
    )
    if (!out.Body) {
      throw new Error('empty object body')
    }
    const statusCode = range ? 206 : 200
    return {
      stream: out.Body,
      statusCode,
      contentLength: out.ContentLength,
      contentRange: out.ContentRange,
      contentType: out.ContentType,
      totalSize: out.ContentLength,
    }
  }
  const full = path.join(LOCAL_ROOT, key)
  const st = await stat(full)
  const totalSize = st.size
  if (!range) {
    return {
      stream: createReadStream(full),
      statusCode: 200,
      contentLength: totalSize,
      totalSize,
    }
  }
  const parsed = parseHttpByteRange(range, totalSize)
  if (!parsed) {
    const err = new Error('invalid range')
    err.code = 'INVALID_RANGE'
    throw err
  }
  const { start, end, size } = parsed
  return {
    stream: createReadStream(full, { start, end }),
    statusCode: 206,
    contentLength: size,
    contentRange: `bytes ${start}-${end}/${totalSize}`,
    totalSize,
  }
}

/**
 * @param {string} rangeHeader
 * @param {number} totalSize
 */
export function parseHttpByteRange(rangeHeader, totalSize) {
  if (!rangeHeader?.startsWith('bytes=')) return null
  const spec = rangeHeader.slice(6).trim().split(',')[0]?.trim()
  const m = /^(\d*)-(\d*)$/.exec(spec ?? '')
  if (!m) return null
  let start
  let end
  if (m[1] === '') {
    const suffix = parseInt(m[2], 10)
    if (!Number.isFinite(suffix) || suffix < 1) return null
    start = Math.max(0, totalSize - suffix)
    end = totalSize - 1
  } else {
    start = parseInt(m[1], 10)
    end = m[2] === '' ? totalSize - 1 : parseInt(m[2], 10)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= totalSize) {
    return null
  }
  end = Math.min(end, totalSize - 1)
  return { start, end, size: end - start + 1 }
}

/**
 * R2 전용 signed URL. 로컬 스토리지일 때는 null (호출측에서 JWT 다운로드 URL 사용)
 * @param {string} key
 * @param {number} expiresSec
 */
export async function consentGetSignedDownloadUrl(key, expiresSec = 900) {
  const c = r2Credentials()
  const client = getS3()
  if (!client || !c) {
    return null
  }
  const command = new GetObjectCommand({
    Bucket: c.bucket,
    Key: key,
  })
  return getSignedUrl(client, command, { expiresIn: expiresSec })
}

/** 원수사 소식 첨부 등 불변 URL에 긴 캐시 (키에 UUID 포함으로 갱신 시 신규 객체). */
export function getR2InsurerAttachmentsCacheControl() {
  const raw = process.env.R2_INSURER_ATTACHMENTS_CACHE_CONTROL?.trim()
  return raw || 'public, max-age=31536000'
}

/** presigned PUT 시 서명에 포함된 Cache-Control 을 클라이언트 PUT 헤더에도 넣어야 합니다. */
export function buildR2PresignedPutHeaders(cacheControl) {
  if (!cacheControl) {
    return {}
  }
  return { 'Cache-Control': cacheControl }
}

/**
 * R2 업로드용 presigned PUT URL (원수사 소식 첨부 등).
 * CacheControl 을 넣으면 클라이언트 PUT 시 동일한 Cache-Control 헤더를 반드시 보내야 합니다.
 * @param {string} key
 * @param {string} contentType
 * @param {number} expiresSec
 * @param {{ cacheControl?: string | null }} [opts]
 */
export async function r2GetPresignedPutUrl(key, contentType, expiresSec = 900, opts = {}) {
  const c = r2Credentials()
  const client = getS3()
  if (!client || !c) {
    return null
  }
  const cacheControl =
    opts.cacheControl === undefined ? getR2InsurerAttachmentsCacheControl() : opts.cacheControl
  /** @type {import('@aws-sdk/client-s3').PutObjectCommandInput} */
  const input = {
    Bucket: c.bucket,
    Key: key,
    ContentType: contentType || 'application/octet-stream',
  }
  if (cacheControl) {
    input.CacheControl = cacheControl
  }
  const command = new PutObjectCommand(input)
  return getSignedUrl(client, command, { expiresIn: expiresSec })
}

/** 공개 CDN 베이스 (끝 슬래시 없음). R2 커스텀 도메인 또는 Workers. */
export function getR2PublicCdnBase() {
  return String(
    process.env.R2_PUBLIC_CDN_BASE ??
      process.env.R2_PUBLIC_URL ??
      'https://cdn.platform-assets.com',
  ).replace(/\/$/, '')
}
