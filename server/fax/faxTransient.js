import { mockAllowed, REAL_FAX_PROVIDERS } from './provider.js'
import { isLguplusTransientResultCode } from './lguplusProvider.js'

/**
 * Popbill retries busy lines up to 3 times and may switch carrier up to 3 times in the
 * vendor SDK — do not add app-level auto-retry for popbill (operational duplicate risk).
 *
 * @param {string} provider
 * @param {{ transient?: boolean, providerStatus?: string | null, reason?: string | null }} result
 * @param {{ provider_status?: string | null, reason?: string | null, scenario?: string }} job
 */
export function isTransientFaxFailure(provider, result, job) {
  if (result?.transient === true) return true
  const name = String(provider ?? job?.provider ?? '')
  if (name === 'mock') {
    const scenario = String(job?.scenario ?? '')
    return scenario === 'busy' || scenario === 'transient_busy'
  }
  if (name === 'lguplus') {
    const code = result?.providerStatus ?? job?.provider_status
    return isLguplusTransientResultCode(code)
  }
  if (name === 'popbill') return false
  if (name === 'telnyx') {
    const reason = String(result?.reason ?? job?.reason ?? '')
    return (
      reason.includes('통화 중') ||
      reason.includes('응답이 없습니다') ||
      reason.includes('연결이 끊어졌습니다')
    )
  }
  return false
}

/** @param {string} provider */
export function autoRetryAllowedForProvider(provider, env = process.env) {
  if (provider === 'mock') return mockAllowed(env)
  return REAL_FAX_PROVIDERS.includes(provider ?? '')
}

/** @param {number} nextAutoRetryCount 1-based count on the new job */
export function retryBackoffMinutes(nextAutoRetryCount) {
  return nextAutoRetryCount <= 1 ? 5 : 15
}