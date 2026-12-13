import { createHmac, timingSafeEqual } from 'node:crypto'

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
    return [...finalStates, 'ACCEPTED', 'SENDING'].includes(value)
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
    return {
      status: 'FAILED',
      sent: 0,
      reason:
        {
          invalid: '번호 오류',
          unavailable: '수신 불가',
          busy: '통화 중',
          api_error: '요청 실패',
          balance: '잔액 부족',
        }[scenario] ?? '전송 실패',
    }
  }
}
export const providers = new Map([['mock', new MockFaxProvider()]])
