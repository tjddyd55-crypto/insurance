import {
  telnyxRealSendAllowed,
  telnyxUserFeatureVisible,
} from './telnyxGates.js'
import {
  popbillRealSendAllowed,
  popbillUserFeatureVisible,
} from './popbillGates.js'
import {
  lguplusRealSendAllowed,
  lguplusUserFeatureVisible,
} from './lguplusGates.js'

/** FAX_PROVIDER 및 admin 설정에서 허용하는 프로바이더 id */
export const KNOWN_FAX_PROVIDERS = ['mock', 'telnyx', 'popbill', 'lguplus']

/** 실 API 전송·폴링 워커 대상 (mock·lguplus 스텁 제외) */
export const REAL_FAX_PROVIDERS = ['telnyx', 'popbill']

/** 가이드 대기 스텁 — realSend 항상 false */
export const STUB_FAX_PROVIDERS = ['lguplus']

/** @param {string | undefined} provider */
export function isKnownFaxProvider(provider) {
  return KNOWN_FAX_PROVIDERS.includes(provider)
}

/** @param {{ provider?: string, realSend?: boolean }} config @param {Record<string, string | undefined>} env */
export function realSendAllowedFor(config, env = process.env) {
  if (config?.provider === 'telnyx') return telnyxRealSendAllowed(config, env)
  if (config?.provider === 'popbill') return popbillRealSendAllowed(config, env)
  if (config?.provider === 'lguplus') return lguplusRealSendAllowed(config, env)
  return false
}

/** @param {{ provider?: string, enabled?: boolean }} config @param {Record<string, string | undefined>} env */
export function userFeatureVisibleFor(config, env = process.env) {
  return (
    telnyxUserFeatureVisible(config, env) ||
    popbillUserFeatureVisible(config, env) ||
    lguplusUserFeatureVisible(config, env)
  )
}