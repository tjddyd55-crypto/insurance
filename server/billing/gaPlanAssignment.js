/**
 * GA(테넌트)별 월간·연간 요금제 지정 및 사용자 결제 시 effective plan code.
 */

import { INSURANCE_BASIC_PLAN_CODE } from '../insurance-billing/config.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import {
  fetchBillingPlanDefinition,
  fetchBillingPlanRowByCode,
  fetchInsuranceBasicPlanDefinition,
  getGaDefaultPlanCode,
} from './billingPlanService.js'
import { DEFAULT_ANNUAL_PLAN_CODE, normalizeBillingCycle } from './independentPlanPolicy.js'
import { resolveBillingPlanForUser } from './planResolver.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 */
export async function fetchDefaultAnnualPlanCode(executor) {
  const r = await systemQuery(
    executor,
    `
    SELECT code
    FROM billing_plans
    WHERE code = $1 AND is_active = true
    LIMIT 1
    `,
    [DEFAULT_ANNUAL_PLAN_CODE],
  )
  if (r.rows[0]?.code) {
    return String(r.rows[0].code)
  }
  const fallback = await systemQuery(
    executor,
    `
    SELECT code
    FROM billing_plans
    WHERE cycle = 'yearly' AND is_active = true
    ORDER BY code ASC
    LIMIT 1
    `,
  )
  return fallback.rows[0]?.code ? String(fallback.rows[0].code) : DEFAULT_ANNUAL_PLAN_CODE
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {number} gaId
 */
export async function getGaYearlyPlanCode(executor, gaId) {
  if (!Number.isFinite(gaId) || gaId <= 0) {
    return null
  }
  const r = await systemQuery(
    executor,
    `
    SELECT yearly_plan_code
    FROM ga_billing_settings
    WHERE ga_id = $1
    LIMIT 1
    `,
    [gaId],
  )
  const code = r.rows[0]?.yearly_plan_code
  return code ? String(code).trim() : null
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {number} gaId
 */
export async function resolveGaEffectivePlanCodes(executor, gaId) {
  const monthlyExplicit = Number.isFinite(gaId) && gaId > 0 ? await getGaDefaultPlanCode(executor, gaId) : null
  const yearlyExplicit = Number.isFinite(gaId) && gaId > 0 ? await getGaYearlyPlanCode(executor, gaId) : null
  const monthlyPlanCode = monthlyExplicit ?? INSURANCE_BASIC_PLAN_CODE
  const yearlyPlanCode = yearlyExplicit ?? (await fetchDefaultAnnualPlanCode(executor))
  return {
    gaId: Number.isFinite(gaId) ? gaId : null,
    monthlyPlanCode,
    yearlyPlanCode,
    monthlySource: monthlyExplicit ? 'ga_default' : 'system_default',
    yearlySource: yearlyExplicit ? 'ga_yearly' : 'system_default',
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 */
export async function resolveMonthlyPlanCodeForUser(executor, userId) {
  const resolved = await resolveBillingPlanForUser(executor, userId)
  return resolved.planCode
}

/**
 * 체크아웃·결제에 쓸 billing_plans.code (주기별 독립 요금제).
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 * @param {unknown} billingCycle
 */
export async function resolveChargePlanCodeForUser(executor, userId, billingCycle) {
  const cycle = normalizeBillingCycle(billingCycle)
  if (cycle === 'monthly') {
    return resolveMonthlyPlanCodeForUser(executor, userId)
  }
  const userR = await systemQuery(
    executor,
    `SELECT ga_id FROM users WHERE id = $1 AND is_deleted = false LIMIT 1`,
    [userId],
  )
  const gaId = Number(userR.rows[0]?.ga_id)
  const gaCodes = await resolveGaEffectivePlanCodes(executor, gaId)
  const yearlyRow = await fetchBillingPlanRowByCode(executor, gaCodes.yearlyPlanCode, { allowInactive: true })
  if (!yearlyRow) {
    return resolveMonthlyPlanCodeForUser(executor, userId)
  }
  return gaCodes.yearlyPlanCode
}

/**
 * 쿠폰 applies_to_plan_code 검증용 월간(또는 명시) 요금제 코드.
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 * @param {{ explicitPlanCode?: string | null }} [opts]
 */
export async function resolvePromotionPlanCodeForUser(executor, userId, opts = {}) {
  const explicit = String(opts.explicitPlanCode ?? '').trim()
  if (explicit) {
    return explicit
  }
  return resolveMonthlyPlanCodeForUser(executor, userId)
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 */
export async function getGaBillingPlansForUser(executor, userId) {
  const userR = await systemQuery(
    executor,
    `SELECT ga_id FROM users WHERE id = $1 AND is_deleted = false LIMIT 1`,
    [userId],
  )
  const gaId = Number(userR.rows[0]?.ga_id)
  const codes = await resolveGaEffectivePlanCodes(executor, gaId)
  const [monthlyPlan, yearlyPlan] = await Promise.all([
    fetchBillingPlanDefinition(executor, codes.monthlyPlanCode, { requireActive: false }),
    fetchBillingPlanDefinition(executor, codes.yearlyPlanCode, { requireActive: false }),
  ])
  return {
    monthly: {
      planCode: codes.monthlyPlanCode,
      source: codes.monthlySource,
      label: monthlyPlan.label,
      totalAmount: monthlyPlan.totalAmount,
      cycle: 'monthly',
      baseUsageMonths: 1,
      bonusUsageMonths: 0,
    },
    yearly: {
      planCode: codes.yearlyPlanCode,
      source: codes.yearlySource,
      label: yearlyPlan.label,
      totalAmount: yearlyPlan.totalAmount,
      cycle: 'yearly',
    },
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {number} gaId
 * @param {{ monthlyPlanCode?: string | null; yearlyPlanCode?: string | null }} body
 */
export async function updateGaBillingPlanAssignment(executor, gaId, body) {
  const gaR = await systemQuery(
    executor,
    `SELECT id FROM ga_companies WHERE id = $1 AND is_deleted = false LIMIT 1`,
    [gaId],
  )
  if (gaR.rowCount === 0) {
    throw new Error('ga_not_found')
  }

  const hasMonthly = Object.prototype.hasOwnProperty.call(body, 'monthlyPlanCode')
    || Object.prototype.hasOwnProperty.call(body, 'monthly_plan_code')
    || Object.prototype.hasOwnProperty.call(body, 'planCode')
    || Object.prototype.hasOwnProperty.call(body, 'plan_code')
  const hasYearly = Object.prototype.hasOwnProperty.call(body, 'yearlyPlanCode')
    || Object.prototype.hasOwnProperty.call(body, 'yearly_plan_code')

  if (hasMonthly) {
    const raw = body.monthlyPlanCode ?? body.monthly_plan_code ?? body.planCode ?? body.plan_code
    await updateGaMonthlyPlanCode(executor, gaId, raw)
  }
  if (hasYearly) {
    const raw = body.yearlyPlanCode ?? body.yearly_plan_code
    await updateGaYearlyPlanCode(executor, gaId, raw)
  }

  return resolveGaBillingPlanAssignmentAdmin(executor, gaId)
}

async function updateGaMonthlyPlanCode(executor, gaId, rawPlanCode) {
  const normalized = rawPlanCode == null ? '' : String(rawPlanCode).trim()
  if (!normalized) {
    await systemQuery(executor, `DELETE FROM ga_billing_settings WHERE ga_id = $1`, [gaId])
    return
  }
  const plan = await fetchBillingPlanDefinition(executor, normalized, { requireActive: true })
  const existingYearly = await getGaYearlyPlanCode(executor, gaId)
  await systemQuery(
    executor,
    `
    INSERT INTO ga_billing_settings (ga_id, default_plan_code, yearly_plan_code)
    VALUES ($1, $2, $3)
    ON CONFLICT (ga_id) DO UPDATE
      SET default_plan_code = EXCLUDED.default_plan_code,
          updated_at = NOW()
    `,
    [gaId, plan.dbCode, existingYearly],
  )
}

async function updateGaYearlyPlanCode(executor, gaId, rawPlanCode) {
  const normalized = rawPlanCode == null ? '' : String(rawPlanCode).trim()
  let yearlyCode = null
  if (normalized) {
    const plan = await fetchBillingPlanDefinition(executor, normalized, { requireActive: true })
    yearlyCode = plan.dbCode
  }
  const monthlyCode = (await getGaDefaultPlanCode(executor, gaId)) ?? (await fetchInsuranceBasicPlanDefinition(executor)).dbCode
  await systemQuery(
    executor,
    `
    INSERT INTO ga_billing_settings (ga_id, default_plan_code, yearly_plan_code)
    VALUES ($1, $2, $3)
    ON CONFLICT (ga_id) DO UPDATE
      SET yearly_plan_code = EXCLUDED.yearly_plan_code,
          updated_at = NOW()
    `,
    [gaId, monthlyCode, yearlyCode],
  )
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {number} gaId
 */
export async function resolveGaBillingPlanAssignmentAdmin(executor, gaId) {
  const codes = await resolveGaEffectivePlanCodes(executor, gaId)
  const [monthlyPlan, yearlyPlan] = await Promise.all([
    fetchBillingPlanDefinition(executor, codes.monthlyPlanCode, { allowInactive: true, requireActive: false }),
    fetchBillingPlanDefinition(executor, codes.yearlyPlanCode, { allowInactive: true, requireActive: false }),
  ])
  return {
    gaId,
    monthlyPlanCode: codes.monthlySource === 'ga_default' ? codes.monthlyPlanCode : null,
    yearlyPlanCode: codes.yearlySource === 'ga_yearly' ? codes.yearlyPlanCode : null,
    effectiveMonthlyPlanCode: codes.monthlyPlanCode,
    effectiveYearlyPlanCode: codes.yearlyPlanCode,
    monthlyPlanLabel: monthlyPlan.label,
    yearlyPlanLabel: yearlyPlan.label,
    monthlyTotalAmount: monthlyPlan.totalAmount,
    yearlyTotalAmount: yearlyPlan.totalAmount,
  }
}