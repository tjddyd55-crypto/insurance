/** @param {Record<string, string | undefined>} env */
export function lguplusEnvReady(env = process.env) {
  return (
    env.FAX_FEATURE_ENABLED !== 'false' &&
    env.FAX_PROVIDER === 'lguplus' &&
    Boolean(env.LGFAX_DOC_DIR) &&
    env.LGFAX_SCHEMA_ENABLED === 'true'
  )
}

/** @param {{ provider?: string, realSend?: boolean, enabled?: boolean }} config @param {Record<string, string | undefined>} env */
export function lguplusRealSendAllowed(config, env = process.env) {
  return (
    config?.provider === 'lguplus' &&
    config?.realSend === true &&
    env.FAX_PROVIDER === 'lguplus' &&
    env.FAX_REAL_SEND_ENABLED === 'true' &&
    Boolean(env.LGFAX_DOC_DIR) &&
    env.LGFAX_SCHEMA_ENABLED === 'true'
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
export function lguplusUserFeatureVisible(config, env = process.env) {
  if (!config?.enabled || env.FAX_FEATURE_ENABLED === 'false') return false
  if (mockDevAllowed(env) && config.provider === 'mock') return true
  if (config.provider === 'lguplus' && env.FAX_PROVIDER === 'lguplus') return true
  return false
}