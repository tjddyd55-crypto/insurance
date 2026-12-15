/**
 * 갱신 결제에 쓸 billing_plans.code (주기·레거시 연간·독립 연간 전환 SSOT).
 */

import { resolveChargePlanCodeForUser } from '../billing/gaPlanAssignment.js'
import {
  normalizeBillingCycle,
  normalizePlanCycle,
} from '../billing/independentPlanPolicy.js'
import {
  loadBillingPlanAmounts,
  resolveEffectiveRenewalBillingCycle,
} from './subscriptionManageActions.js'

/**
 * @param {{ billing_cycle?: string; billingCycle?: string; pending_billing_cycle?: string | null; pendingBillingCycle?: string | null; plan_code?: string; planCode?: string; status?: string }} subRow
 */
function normalizeSubForRenewal(subRow) {
  return {
    billingCycle: subRow?.billing_cycle ?? subRow?.billingCycle,
    pendingBillingCycle: subRow?.pending_billing_cycle ?? subRow?.pendingBillingCycle,
    planCode: String(subRow?.plan_code ?? subRow?.planCode ?? '').trim(),
    status: String(subRow?.status ?? '').trim(),
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 * @param {Parameters<typeof normalizeSubForRenewal>[0]} subRow
 */
export async function resolveRenewalChargePlanCode(executor, userId, subRow) {
  const sub = normalizeSubForRenewal(subRow)
  const chargeCycle = resolveEffectiveRenewalBillingCycle(sub)
  const subPlanCode = sub.planCode
  const subPlanRow = subPlanCode ? await loadBillingPlanAmounts(executor, subPlanCode) : null

  const isLegacyAnnualRenewal =
    chargeCycle === 'yearly'
    && normalizeBillingCycle(sub.billingCycle) === 'yearly'
    && normalizePlanCycle(subPlanRow?.cycle) === 'monthly'

  if (isLegacyAnnualRenewal) {
    return subPlanCode
  }

  if (chargeCycle === 'yearly') {
    return resolveChargePlanCodeForUser(executor, userId, 'yearly')
  }

  if (normalizePlanCycle(subPlanRow?.cycle) === 'yearly') {
    return resolveChargePlanCodeForUser(executor, userId, 'monthly')
  }

  return subPlanCode || (await resolveChargePlanCodeForUser(executor, userId, 'monthly'))
}