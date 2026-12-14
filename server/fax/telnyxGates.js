import { number } from './faxPhone.js'

/** @param {Record<string, string | undefined>} env */
export function telnyxEnvReady(env = process.env) {
  return (
    env.FAX_FEATURE_ENABLED !== 'false' &&
    env.FAX_PROVIDER === 'telnyx' &&
    Boolean(env.TELNYX_API_KEY) &&
    Boolean(env.TELNYX_CONNECTION_ID) &&
    Boolean(env.TELNYX_FROM_NUMBER)
  )
}

/** @param {{ provider?: string, realSend?: boolean, enabled?: boolean }} config @param {Record<string, string | undefined>} env */
export function telnyxRealSendAllowed(config, env = process.env) {
  return (
    config?.provider === 'telnyx' &&
    config?.realSend === true &&
    env.FAX_PROVIDER === 'telnyx' &&
    env.FAX_REAL_SEND_ENABLED === 'true' &&
    Boolean(env.TELNYX_API_KEY) &&
    Boolean(env.TELNYX_CONNECTION_ID) &&
    Boolean(env.TELNYX_FROM_NUMBER)
  )
}

function mockDevAllowed(env = process.env) {
  const stage = env.RAILWAY_ENVIRONMENT_NAME?.toLowerCase()
  return (
    (stage
      ? ['development', 'dev'].includes(stage)
      : ['test', 'development'].includes(env.NODE_ENV)) &&
    env.FAX_FEATURE_ENABLED !== 'false' &&
    (env.FAX_PROVIDER ?? 'mock') === 'mock' &&
    env.FAX_REAL_SEND_ENABLED !== 'true'
  )
}

/** @param {{ provider?: string, enabled?: boolean }} config @param {Record<string, string | undefined>} env */
export function telnyxUserFeatureVisible(config, env = process.env) {
  if (!config?.enabled || env.FAX_FEATURE_ENABLED === 'false') return false
  if (mockDevAllowed(env) && config.provider === 'mock') return true
  if (config.provider === 'telnyx' && env.FAX_PROVIDER === 'telnyx') return true
  return false
}

/** @param {string} domesticRecipient @param {Record<string, string | undefined>} env */
export function recipientInAllowlist(domesticRecipient, env = process.env) {
  const raw = env.FAX_RECIPIENT_ALLOWLIST
  if (!raw?.trim()) return true
  const domestic = number(domesticRecipient)
  if (!domestic) return false
  return raw
    .split(',')
    .map((part) => number(part.trim()))
    .filter(Boolean)
    .includes(domestic)
}

export function realSendGateMessage() {
  return '실제 팩스 발송이 비활성화되어 있습니다. 관리자 설정과 서버 환경을 확인해 주세요.'
}

export function allowlistRejectMessage() {
  return '테스트 허용 번호가 아닙니다. FAX_RECIPIENT_ALLOWLIST를 확인해 주세요.'
}