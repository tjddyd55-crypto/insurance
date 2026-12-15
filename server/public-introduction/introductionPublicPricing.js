import { fetchBillingPlanRowByCode } from '../billing/billingPlanService.js'
import {
  DEFAULT_ANNUAL_PLAN_CODE,
  resolveIndependentPlanTotal,
  resolvePlanBaseUsageMonths,
  resolvePlanBonusUsageMonths,
} from '../billing/independentPlanPolicy.js'
import { resolveIntroductionPublicCoupon } from './introductionPublicCoupon.js'

export const INTRO_MONTHLY_PLAN_CODE = 'insurance_basic'

/**
 * @param {Record<string, unknown> | null | undefined} row
 */
export function mapIntroductionMonthlyPlan(row) {
  if (!row || row.is_active === false) {
    return null
  }
  return {
    code: String(row.code ?? INTRO_MONTHLY_PLAN_CODE),
    name: String(row.name ?? ''),
    totalAmount: resolveIndependentPlanTotal(row),
    usageMonths: resolvePlanBaseUsageMonths(row),
  }
}

/**
 * @param {Record<string, unknown> | null | undefined} row
 */
export function mapIntroductionAnnualPlan(row) {
  if (!row || row.is_active === false) {
    return null
  }
  const baseUsageMonths = resolvePlanBaseUsageMonths(row)
  const bonusUsageMonths = resolvePlanBonusUsageMonths(row)
  return {
    code: String(row.code ?? DEFAULT_ANNUAL_PLAN_CODE),
    name: String(row.name ?? ''),
    totalAmount: resolveIndependentPlanTotal(row),
    baseUsageMonths,
    bonusUsageMonths,
    totalUsageMonths: baseUsageMonths + bonusUsageMonths,
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ now?: Date; couponCodeRaw?: string }} [opts]
 */
export async function buildIntroductionPricingPayload(executor, opts = {}) {
  const [monthlyRow, annualRow, coupon] = await Promise.all([
    fetchBillingPlanRowByCode(executor, INTRO_MONTHLY_PLAN_CODE),
    fetchBillingPlanRowByCode(executor, DEFAULT_ANNUAL_PLAN_CODE),
    resolveIntroductionPublicCoupon(executor, {
      now: opts.now,
      couponCodeRaw: opts.couponCodeRaw,
    }),
  ])

  return {
    ok: true,
    plans: {
      monthly: mapIntroductionMonthlyPlan(monthlyRow),
      annual: mapIntroductionAnnualPlan(annualRow),
    },
    coupon,
  }
}