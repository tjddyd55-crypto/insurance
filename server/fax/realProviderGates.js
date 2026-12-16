import {
  telnyxRealSendAllowed,
  telnyxUserFeatureVisible,
} from './telnyxGates.js'
import {
  popbillRealSendAllowed,
  popbillUserFeatureVisible,
} from './popbillGates.js'

export const REAL_FAX_PROVIDERS = ['telnyx', 'popbill']

/** @param {{ provider?: string, realSend?: boolean }} config @param {Record<string, string | undefined>} env */
export function realSendAllowedFor(config, env = process.env) {
  if (config?.provider === 'telnyx') return telnyxRealSendAllowed(config, env)
  if (config?.provider === 'popbill') return popbillRealSendAllowed(config, env)
  return false
}

/** @param {{ provider?: string, enabled?: boolean }} config @param {Record<string, string | undefined>} env */
export function userFeatureVisibleFor(config, env = process.env) {
  return (
    telnyxUserFeatureVisible(config, env) ||
    popbillUserFeatureVisible(config, env)
  )
}