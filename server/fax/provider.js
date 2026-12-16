/**
 * 팩스 프로바이더 중립 계약 (job 행: provider + provider_id 유지)
 *
 * - sendFax({ id, recipient, bytes }) — recipient 는 국내 숫자만
 *   → { providerId, status: 'ACCEPTED', providerStatus? }
 * - getFaxStatus(job) → {
 *     status: QUEUED|ACCEPTED|SENDING|SUCCESS|PARTIAL_SUCCESS|FAILED|CANCELED|UNKNOWN,
 *     sent, reason?, providerStatus?, receiptNum?,
 *   }
 * - 거부 오류: err.faxHttpStatus (4xx). 일시 오류: err.faxTransient === true
 * - getCapabilities / normalizeStatus / estimateCost / getBalance 는 프로바이더별
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { TelnyxFaxProvider } from './telnyxProvider.js'
import { PopbillFaxProvider } from './popbillProvider.js'
import { LguplusFaxProvider } from './lguplusProvider.js'
export { toE164, mapTelnyxFailureReason, mapTelnyxWebhookEvent } from './telnyxProvider.js'
export {
  mapPopbillFaxResult,
  parsePopbillKstDateTime,
  verifyPopbillWebhookAuth,
} from './popbillProvider.js'
export {
  telnyxRealSendAllowed,
  telnyxUserFeatureVisible,
  recipientInAllowlist,
  realSendGateMessage,
  allowlistRejectMessage,
} from './telnyxGates.js'
export {
  popbillRealSendAllowed,
  popbillUserFeatureVisible,
  popbillEnvReady,
} from './popbillGates.js'
export {
  KNOWN_FAX_PROVIDERS,
  REAL_FAX_PROVIDERS,
  STUB_FAX_PROVIDERS,
  isKnownFaxProvider,
  realSendAllowedFor,
  userFeatureVisibleFor,
} from './realProviderGates.js'
export {
  lguplusRealSendAllowed,
  lguplusUserFeatureVisible,
  lguplusEnvReady,
} from './lguplusGates.js'
export { mapLguplusFaxResult, LGFAX_MAX_BYTES } from './lguplusProvider.js'

export const scenarios = [
  'success',
  'invalid',
  'unavailable',
  'busy',
  'delay',
  'api_error',
  'partial',
  'unknown',
  'balance',
  'cancel',
  'restart',
  'transient_busy',
]
export function mockAllowed(env = process.env) {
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
export { number } from './faxPhone.js'
import { number } from './faxPhone.js'
export const finalStates = ['SUCCESS', 'FAILED', 'PARTIAL_SUCCESS', 'CANCELED']
export class MockFaxProvider {
  getCapabilities() {
    return { cancel: true, webhook: true, balance: false, real: false }
  }
  getBalance() {
    return null
  }
  estimateCost(pages, unit) {
    return (BigInt(pages) * BigInt(unit)).toString()
  }
  normalizeStatus(value) {
    return [...finalStates, 'ACCEPTED', 'SENDING', 'SUBMITTING', 'QUEUED'].includes(
      value,
    )
      ? value
      : 'UNKNOWN'
  }
  verifyWebhook(bytes, signature, secret) {
    if (!secret || !Buffer.isBuffer(bytes) || !/^\w{64}$/.test(signature ?? ''))
      return false
    return timingSafeEqual(
      Buffer.from(createHmac('sha256', secret).update(bytes).digest('hex')),
      Buffer.from(signature, 'ascii'),
    )
  }
  async sendFax({ id, recipient, bytes }) {
    if (!number(recipient) || !bytes?.length)
      throw new Error('invalid mock input')
    return { providerId: 'mock-' + id, status: 'ACCEPTED' }
  }
  async cancelFax() {
    return { status: 'CANCELED', sent: 0 }
  }
  async getFaxStatus({ scenario, pages, created_at }) {
    if (scenario === 'restart' || scenario === 'unknown')
      return { status: 'UNKNOWN', sent: 0 }
    if (
      scenario === 'delay' &&
      Date.now() - new Date(created_at).getTime() < 15000
    )
      return { status: 'SENDING', sent: 0 }
    if (scenario === 'cancel') return this.cancelFax()
    if (scenario === 'partial' && pages > 1)
      return {
        status: 'PARTIAL_SUCCESS',
        sent: pages - 1,
        reason: '일부 페이지만 전송',
      }
    if (['success', 'delay'].includes(scenario))
      return { status: 'SUCCESS', sent: pages }
    const transient = scenario === 'busy' || scenario === 'transient_busy'
    return {
      status: 'FAILED',
      sent: 0,
      transient,
      reason:
        {
          invalid: '번호 오류',
          unavailable: '수신 불가',
          busy: '통화 중',
          transient_busy: '통화 중',
          api_error: '요청 실패',
          balance: '잔액 부족',
        }[scenario] ?? '전송 실패',
    }
  }
}

export const providers = new Map([
  ['mock', new MockFaxProvider()],
  ['telnyx', new TelnyxFaxProvider()],
  ['popbill', new PopbillFaxProvider()],
  ['lguplus', new LguplusFaxProvider()],
])
