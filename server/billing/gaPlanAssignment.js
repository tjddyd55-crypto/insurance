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
import {
  DEFAULT_ANNUAL_PLAN_CODE,
  isLegacyDerivedAnnualCharge,
  normalizeBillingCycle,
  normalizePlanCycle,
  resolvePlanBaseUsageMonths,
  resolvePlanBonusUsageMonths,
  resolvePlanPaymentAmountsFromRow,
  resolveSubscriptionUsageMonths,
} from './independentPlanPolicy.js'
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
  return fallback.rows[0]?.code ? String(fallback.rows[0].code) : null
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
  const defaultAnnual = await fetchDefaultAnnualPlanCode(executor)
  const yearlyPlanCode = yearlyExplicit ?? defaultAnnual ?? DEFAULT_ANNUAL_PLAN_CODE
  const yearlySource = yearlyExplicit
    ? 'ga_yearly'
    : defaultAnnual
      ? 'system_default'
      : 'legacy_monthly_row'
  return {
    gaId: Number.isFinite(gaId) ? gaId : null,
    monthlyPlanCode,
    yearlyPlanCode,
    monthlySource: monthlyExplicit ? 'ga_default' : 'system_default',
    yearlySource,
  }
}

/**
 * 신규 연간 결제에 쓸 활성 독립 연간 요금제 code. 없으면 null(레거시 월간 행 + 월×10).
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string | null | undefined} yearlyPlanCode
 */
async function resolveActiveIndependentYearlyPlanCode(executor, yearlyPlanCode) {
  const code = yearlyPlanCode ? String(yearlyPlanCode).trim() : ''
  if (!code) {
    return null
  }
  const row = await fetchBillingPlanRowByCode(executor, code, { allowInactive: true })
  if (!row || row.is_active === false || normalizePlanCycle(row.cycle) !== 'yearly') {
    return null
  }
  return code
}

/**
 * @param {Record<string, unknown>} planRow
 * @param {'monthly' | 'yearly'} billingCycle
 */
function mapPlanOfferFromRow(planRow, billingCycle) {
  const cycle = normalizeBillingCycle(billingCycle)
  const amounts = resolvePlanPaymentAmountsFromRow(planRow, cycle)
  const legacyDerived = isLegacyDerivedAnnualCharge(planRow, cycle)
  const baseUsageMonths = resolvePlanBaseUsageMonths(planRow)
  const bonusUsageMonths = resolvePlanBonusUsageMonths(planRow)
  const totalUsageMonths = resolveSubscriptionUsageMonths(planRow, cycle)
  return {
    planCode: String(planRow.code ?? ''),
    label: String(planRow.name ?? planRow.code ?? ''),
    totalAmount: amounts.totalAmount,
    cycle: normalizePlanCycle(planRow.cycle),
    billingCycle: cycle,
    baseUsageMonths,
    bonusUsageMonths,
    totalUsageMonths,
    legacyDerived,
    independentYearly: cycle === 'yearly' && !legacyDerived,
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
  const activeYearly = await resolveActiveIndependentYearlyPlanCode(executor, gaCodes.yearlyPlanCode)
  if (activeYearly) {
    return activeYearly
  }
  // 기본/지정 연간 요금제가 없거나 비활성 → 기존 레거시(월간 요금제 행 + 월×10) 유지
  return resolveMonthlyPlanCodeForUser(executor, userId)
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
    const row = await fetchBillingPlanRowByCode(executor, explicit, { allowInactive: true })
    if (row && normalizePlanCycle(row.cycle) === 'monthly') {
      return explicit
    }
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
  const resolvedMonthly = await resolveBillingPlanForUser(executor, userId)
  const monthlyRow = await fetchBillingPlanRowByCode(executor, resolvedMonthly.planCode, { allowInactive: true })
  if (!monthlyRow) {
    throw new Error('plan_not_found')
  }
  const monthly = {
    ...mapPlanOfferFromRow(monthlyRow, 'monthly'),
    source: resolvedMonthly.source,
    chargePlanCode: resolvedMonthly.planCode,
  }

  const activeYearlyCode = await resolveActiveIndependentYearlyPlanCode(executor, codes.yearlyPlanCode)
  if (activeYearlyCode) {
    const yearlyRow = await fetchBillingPlanRowByCode(executor, activeYearlyCode, { allowInactive: true })
    return {
      monthly,
      yearly: {
        ...mapPlanOfferFromRow(yearlyRow ?? monthlyRow, 'yearly'),
        source: codes.yearlySource,
        chargePlanCode: activeYearlyCode,
        displayPlanCode: activeYearlyCode,
      },
    }
  }

  return {
    monthly,
    yearly: {
      ...mapPlanOfferFromRow(monthlyRow, 'yearly'),
      source: codes.yearlySource,
      chargePlanCode: codes.monthlyPlanCode,
      displayPlanCode: codes.yearlyPlanCode ?? DEFAULT_ANNUAL_PLAN_CODE,
      fallbackReason: 'no_active_independent_yearly_plan',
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
    const yearlyCode = await getGaYearlyPlanCode(executor, gaId)
    if (!yearlyCode) {
      await systemQuery(executor, `DELETE FROM ga_billing_settings WHERE ga_id = $1`, [gaId])
    } else {
      await systemQuery(
        executor,
        `
        UPDATE ga_billing_settings
        SET default_plan_code = NULL, updated_at = NOW()
        WHERE ga_id = $1
        `,
        [gaId],
      )
    }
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
  const existingMonthly = await getGaDefaultPlanCode(executor, gaId)
  const existingR = await systemQuery(
    executor,
    `SELECT ga_id FROM ga_billing_settings WHERE ga_id = $1 LIMIT 1`,
    [gaId],
  )
  if (existingR.rowCount > 0) {
    await systemQuery(
      executor,
      `
      UPDATE ga_billing_settings
      SET yearly_plan_code = $2, updated_at = NOW()
      WHERE ga_id = $1
      `,
      [gaId, yearlyCode],
    )
    if (!yearlyCode && !existingMonthly) {
      await systemQuery(executor, `DELETE FROM ga_billing_settings WHERE ga_id = $1`, [gaId])
    }
    return
  }
  if (!yearlyCode) {
    return
  }
  await systemQuery(
    executor,
    `
    INSERT INTO ga_billing_settings (ga_id, default_plan_code, yearly_plan_code)
    VALUES ($1, NULL, $2)
    `,
    [gaId, yearlyCode],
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