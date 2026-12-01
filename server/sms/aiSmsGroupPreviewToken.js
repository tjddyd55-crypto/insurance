import crypto from 'node:crypto'

const DEFAULT_TTL_MS = 30 * 60 * 1000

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

function stableIdsHash(ids) {
  return crypto
    .createHash('sha256')
    .update([...new Set(ids)].sort((a, b) => a - b).join(','))
    .digest('hex')
    .slice(0, 32)
}

/**
 * @param {{ userId: string; tenantId: number; customerIds: number[] }} input
 */
export function createAiSmsGroupPreviewToken(input, env = process.env) {
  const customerIds = [...new Set(input.customerIds.map((id) => Number(id)).filter((id) => id > 0))]
  const payload = {
    u: String(input.userId),
    t: Number(input.tenantId),
    h: stableIdsHash(customerIds),
    exp: Date.now() + DEFAULT_TTL_MS,
  }
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = signPayload(payloadB64, env)
  return { token: `${payloadB64}.${sig}`, allowedCustomerIds: customerIds, idsHash: payload.h }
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
    sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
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
  const requested = [...new Set(input.customerIds.map((id) => Number(id)).filter((id) => id > 0))]
  if (stableIdsHash(requested) !== String(payload.h)) {
    return {
      ok: false,
      code: 'PREVIEW_MISMATCH',
      message: '그룹에 포함할 고객 목록이 미리보기와 달라졌습니다. 다시 분석하거나 목록을 확인해 주세요.',
    }
  }
  return { ok: true }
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
  idempotencyCache.clear()
}