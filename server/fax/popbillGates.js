/** @param {Record<string, string | undefined>} env */
export function popbillEnvReady(env = process.env) {
  return (
    env.FAX_FEATURE_ENABLED !== 'false' &&
    env.FAX_PROVIDER === 'popbill' &&
    Boolean(env.POPBILL_LINK_ID) &&
    Boolean(env.POPBILL_SECRET_KEY) &&
    /^\d{10}$/.test(env.POPBILL_CORP_NUM ?? '')
  )
}

/** @param {{ provider?: string, realSend?: boolean, enabled?: boolean }} config @param {Record<string, string | undefined>} env */
export function popbillRealSendAllowed(config, env = process.env) {
  return (
    config?.provider === 'popbill' &&
    config?.realSend === true &&
    env.FAX_PROVIDER === 'popbill' &&
    env.FAX_REAL_SEND_ENABLED === 'true' &&
    Boolean(env.POPBILL_LINK_ID) &&
    Boolean(env.POPBILL_SECRET_KEY) &&
    /^\d{10}$/.test(env.POPBILL_CORP_NUM ?? '')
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
export function popbillUserFeatureVisible(config, env = process.env) {
  if (!config?.enabled || env.FAX_FEATURE_ENABLED === 'false') return false
  if (mockDevAllowed(env) && config.provider === 'mock') return true
  if (config.provider === 'popbill' && env.FAX_PROVIDER === 'popbill') return true
  return false
}

/** @param {Record<string, string | undefined>} env */
export function popbillIsTest(env = process.env) {
  return env.POPBILL_IS_TEST !== 'false'
}