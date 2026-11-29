import {
  isInsuranceBillingEnabled,
  isInsuranceBillingEnforceAccess,
} from './config.js'
import { isInsuranceBillingEntitledStatus } from './subscriptionStatusPolicy.js'
import { evaluateActiveBillingEntitlement } from './subscriptionEntitlementPolicy.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { syncSubscriptionTrialExpiry } from './subscriptionLifecycle.js'
import { resolveApiPolicyPath } from '../utils/apiPolicyPath.js'
import { isFreeLaunchGrantMode } from '../signup/freeLaunchPolicy.js'
import { evaluateApiFeatureAccess, isFeatureFreeApiPath } from '../entitlements/featureApiPolicy.js'
import { isGaMemberUser } from '../entitlements/featureEntitlementPolicy.js'

const BILLING_API_ALLOW_PREFIXES = Object.freeze([
  '/api/auth/',
  '/api/me',
  '/api/account/',
  '/api/subscription/',
  '/api/billing/',
  '/api/feature-request',
  '/api/feature-requests/',
  '/api/ga/validate',
  '/api/public/',
  '/api/health',
])

/**
 * @param {string} requestPath
 */
export function isInsuranceBillingAllowlistedApi(requestPath) {
  if (typeof requestPath !== 'string' || requestPath.length === 0) {
    return false
  }
  return BILLING_API_ALLOW_PREFIXES.some(
    (prefix) => requestPath === prefix || requestPath.startsWith(prefix),
  )
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 */
export async function getInsuranceBillingSubscription(executor, userId) {
  const r = await systemQuery(
    executor,
    `
    SELECT
      bs.id,
      bs.user_id,
      bs.tenant_id,
      bs.plan_code,
      bs.status,
      bs.billing_cycle,
      bs.current_period_start,
      bs.current_period_end,
      bs.trial_started_at,
      bs.trial_ends_at,
      bs.promotion_code_id,
      bs.created_at,
      bs.updated_at
    FROM billing_subscriptions bs
    WHERE bs.user_id = $1
    LIMIT 1
    `,
    [userId],
  )
  const row = r.rows[0] ?? null
  if (!row) {
    return null
  }
  return syncSubscriptionTrialExpiry(executor, row)
}

export { isInsuranceBillingEntitledStatus } from './subscriptionStatusPolicy.js'

/**
 * @param {{ status?: string | null }} subscription
 */
export function evaluateInsuranceBillingEntitlement(subscription) {
  if (!isInsuranceBillingEnabled()) {
    return { entitled: true, enforce: false, status: subscription?.status ?? null }
  }
  if (!isInsuranceBillingEnforceAccess()) {
    return {
      entitled: true,
      enforce: false,
      status: subscription?.status ?? null,
      noticeOnly: true,
    }
  }
  const status = String(subscription?.status ?? 'none').trim().toLowerCase()
  const verdict = evaluateActiveBillingEntitlement(subscription)
  return {
    entitled: verdict.entitled,
    enforce: true,
    status,
    reason: verdict.reason,
  }
}

/**
 * @param {import('express').Request & { user?: { id: string; role: string } }} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 * @param {import('pg').Pool} pool
 */
export async function enforceInsuranceBillingEntitlement(req, res, next, pool) {
  try {
    if (isFreeLaunchGrantMode()) {
      next()
      return
    }
    if (!isInsuranceBillingEnabled() || !isInsuranceBillingEnforceAccess()) {
      next()
      return
    }
    if (!req.user?.id) {
      next()
      return
    }
    if (req.user.role !== 'USER') {
      next()
      return
    }
    const policyPath = resolveApiPolicyPath(req)
    if (isInsuranceBillingAllowlistedApi(policyPath) || isFeatureFreeApiPath(policyPath)) {
      next()
      return
    }

    const subscription = await getInsuranceBillingSubscription(pool, String(req.user.id))
    const billingVerdict = evaluateActiveBillingEntitlement(subscription)
    const accessCtx = {
      hasActivePaidAccess: Boolean(billingVerdict.entitled),
      isGaMember: isGaMemberUser({
        gaCode: req.user?.gaCode,
        gaName: req.user?.gaName,
      }),
    }
    const featureVerdict = evaluateApiFeatureAccess(policyPath, accessCtx, req.method)
    if (featureVerdict.allowed) {
      next()
      return
    }

    if (featureVerdict.reason === 'ga_required') {
      res.status(403).json({
        error: 'GA_MEMBERSHIP_REQUIRED',
        message: '이 기능은 GA 등록 사용자가 이용할 수 있습니다.',
        feature: featureVerdict.feature ?? null,
        redirectPath: '/public-account-restricted',
      })
      return
    }

    const legacyVerdict = evaluateInsuranceBillingEntitlement(subscription)
    res.status(403).json({
      error: 'INSURANCE_BILLING_REQUIRED',
      message: '이 기능은 유료 이용권이 필요합니다.',
      status: legacyVerdict.status,
      feature: featureVerdict.feature ?? null,
      redirectPath: '/billing/required',
    })
  } catch (error) {
    console.error('[enforceInsuranceBillingEntitlement] open-fail:', error)
    next()
  }
}
