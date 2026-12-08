import crypto from 'node:crypto'

const DEFAULT_TTL_MS = 30 * 60 * 1000

/**
 * In-process preview + idempotency stores (single Node process).
 * Production with multiple Railway/instances: use sticky sessions for preview→create
 * or replace with a shared store (Redis/DB). Without that, preview tokens may 404
 * on a different instance than the one that ran /ai/preview.
 */
/** @type {Map<string, { userId: string; tenantId: number; allowedCustomerIds: number[]; querySavePayload?: object | null; createdAt: number }>} */
const previewStore = new Map()

/** @type {Map<string, { groupId: number; createdAt: number }>} */
const idempotencyCache = new Map()

function previewSecret(env = process.env) {
  return String(
    env.SMS_AI_GROUP_PREVIEW_SECRET ??
      env.SMS_CREDENTIALS_SECRET_KEY ??
      'dev-sms-ai-group-preview-secret',
  ).trim()
}

function signPayload(payloadB64, env) {
  return crypto.createHmac('sha256', previewSecret(env)).update(payloadB64).digest('base64url')
}

/**
 * @param {{ userId: string; tenantId: number; customerIds: number[]; querySavePayload?: object | null }} input
 */
export function createAiSmsGroupPreviewToken(input, env = process.env) {
  const allowedCustomerIds = [...new Set(input.customerIds.map((id) => Number(id)).filter((id) => id > 0))].sort(
    (a, b) => a - b,
  )
  const previewId = crypto.randomUUID()
  const payload = {
    pid: previewId,
    u: String(input.userId),
    t: Number(input.tenantId),
    exp: Date.now() + DEFAULT_TTL_MS,
    qsh: input.querySavePayload
      ? crypto.createHash('sha256').update(JSON.stringify(input.querySavePayload)).digest('base64url')
      : null,
  }
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = signPayload(payloadB64, env)
  previewStore.set(previewId, {
    userId: String(input.userId),
    tenantId: Number(input.tenantId),
    allowedCustomerIds,
    querySavePayload: input.querySavePayload ?? null,
    createdAt: Date.now(),
  })
  prunePreviewStore()
  return { token: `${payloadB64}.${sig}`, allowedCustomerIds }
}

function prunePreviewStore() {
  const now = Date.now()
  for (const [key, entry] of previewStore) {
    if (now - entry.createdAt > DEFAULT_TTL_MS) {
      previewStore.delete(key)
    }
  }
}

/**
 * @param {string} token
 * @param {{ userId: string; tenantId: number; customerIds: number[] }} input
 */
export function verifyAiSmsGroupPreviewToken(token, input, env = process.env) {
  const raw = String(token ?? '').trim()
  const dot = raw.lastIndexOf('.')
  if (dot <= 0) {
    return { ok: false, code: 'PREVIEW_INVALID', message: '미리보기가 만료되었습니다. 조건을 다시 분석해 주세요.' }
  }
  const payloadB64 = raw.slice(0, dot)
  const sig = raw.slice(dot + 1)
  const expected = signPayload(payloadB64, env)
  const sigOk =
    sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  if (!sigOk) {
    return { ok: false, code: 'PREVIEW_INVALID', message: '미리보기 인증에 실패했습니다. 조건을 다시 분석해 주세요.' }
  }
  let payload
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, code: 'PREVIEW_INVALID', message: '미리보기 정보가 올바르지 않습니다.' }
  }
  if (Date.now() > Number(payload.exp ?? 0)) {
    return { ok: false, code: 'PREVIEW_EXPIRED', message: '미리보기가 만료되었습니다. 조건을 다시 분석해 주세요.' }
  }
  if (payload.u !== String(input.userId) || Number(payload.t) !== Number(input.tenantId)) {
    return { ok: false, code: 'PREVIEW_SCOPE', message: '다른 계정에서 생성한 미리보기는 사용할 수 없습니다.' }
  }
  const store = previewStore.get(String(payload.pid ?? ''))
  if (!store) {
    return { ok: false, code: 'PREVIEW_EXPIRED', message: '미리보기가 만료되었습니다. 조건을 다시 분석해 주세요.' }
  }
  if (store.userId !== String(input.userId) || Number(store.tenantId) !== Number(input.tenantId)) {
    return { ok: false, code: 'PREVIEW_SCOPE', message: '미리보기 범위가 일치하지 않습니다.' }
  }
  if (store.querySavePayload) {
    const expectedHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(store.querySavePayload))
      .digest('base64url')
    if (payload.qsh && payload.qsh !== expectedHash) {
      return {
        ok: false,
        code: 'PREVIEW_QUERY_TAMPERED',
        message: '미리보기 조건 정보가 올바르지 않습니다. 조건을 다시 분석해 주세요.',
      }
    }
  }
  const allowed = new Set(store.allowedCustomerIds)
  const requested = [...new Set(input.customerIds.map((id) => Number(id)).filter((id) => id > 0))]
  for (const customerId of requested) {
    if (!allowed.has(customerId)) {
      return {
        ok: false,
        code: 'PREVIEW_INJECTED_ID',
        message: '미리보기에 없는 고객은 그룹에 넣을 수 없습니다.',
      }
    }
  }
  return { ok: true, querySavePayload: store.querySavePayload ?? null }
}

/**
 * @param {{ tenantId: number; userId: string; key: string }} scope
 */
export function resolveAiSmsGroupIdempotency(scope, key) {
  const normalized = String(key ?? '').trim()
  if (!normalized) return null
  const cacheKey = `${scope.tenantId}:${scope.userId}:${normalized}`
  const hit = idempotencyCache.get(cacheKey)
  if (!hit) return null
  if (Date.now() - hit.createdAt > DEFAULT_TTL_MS) {
    idempotencyCache.delete(cacheKey)
    return null
  }
  return hit.groupId
}

/**
 * @param {{ tenantId: number; userId: string; key: string; groupId: number }} scope
 */
export function rememberAiSmsGroupIdempotency(scope, key, groupId) {
  const normalized = String(key ?? '').trim()
  if (!normalized) return
  const cacheKey = `${scope.tenantId}:${scope.userId}:${normalized}`
  idempotencyCache.set(cacheKey, { groupId: Number(groupId), createdAt: Date.now() })
}

export function clearAiSmsGroupCachesForTests() {
  previewStore.clear()
  idempotencyCache.clear()
}