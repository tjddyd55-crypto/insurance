/**
 * 월간·연간 독립 요금제 SSOT (서버 결제·견적·구독 기간).
 * 레거시: cycle=monthly 요금제 + billing_cycle=yearly → 월×10 결제·12개월 이용(기존 구독 유지).
 */

import {
  ANNUAL_PAID_MONTHS,
  ANNUAL_USAGE_MONTHS,
  computeAnnualAmounts,
  splitVatInclusiveTotal,
} from '../lib/billingAmounts.js'

export const DEFAULT_ANNUAL_PLAN_CODE = 'insurance_annual'
export const DEFAULT_MONTHLY_USAGE_MONTHS = 1
export const DEFAULT_ANNUAL_BASE_USAGE_MONTHS = 12
export const DEFAULT_ANNUAL_BONUS_USAGE_MONTHS = 2
/** 신규 시드 전용 — 기존 행 amount 는 마이그레이션에서 덮어쓰지 않음 */
export const SEED_DEFAULT_MONTHLY_TOTAL = 14900
export const SEED_DEFAULT_ANNUAL_TOTAL = 178800

/**
 * @param {unknown} raw
 * @returns {'monthly' | 'yearly'}
 */
export function normalizeBillingCycle(raw) {
  return String(raw ?? 'monthly').trim().toLowerCase() === 'yearly' ? 'yearly' : 'monthly'
}

/**
 * @param {unknown} raw
 * @returns {'monthly' | 'yearly'}
 */
export function normalizePlanCycle(raw) {
  return String(raw ?? 'monthly').trim().toLowerCase() === 'yearly' ? 'yearly' : 'monthly'
}

/**
 * @param {Record<string, unknown> | null | undefined} planRow
 */
export function resolveMonthlyConfiguredTotal(planRow) {
  const raw = planRow?.monthly_total ?? planRow?.amount ?? 8800
  return Math.max(0, Math.round(Number(raw) || 0))
}

/**
 * @param {Record<string, unknown> | null | undefined} planRow
 */
export function resolveIndependentPlanTotal(planRow) {
  const raw = planRow?.amount ?? planRow?.monthly_total ?? 0
  return Math.max(0, Math.round(Number(raw) || 0))
}

/**
 * @param {Record<string, unknown> | null | undefined} planRow
 * @param {'monthly' | 'yearly'} billingCycle 결제 주기(구독·청구)
 */
export function isLegacyDerivedAnnualCharge(planRow, billingCycle) {
  return (
    normalizeBillingCycle(billingCycle) === 'yearly' &&
    normalizePlanCycle(planRow?.cycle) === 'monthly'
  )
}

/**
 * @param {Record<string, unknown> | null | undefined} planRow
 */
export function resolvePlanBaseUsageMonths(planRow) {
  const raw = Number(planRow?.base_usage_months ?? planRow?.baseUsageMonths)
  if (Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw)
  }
  return normalizePlanCycle(planRow?.cycle) === 'yearly' ? DEFAULT_ANNUAL_BASE_USAGE_MONTHS : DEFAULT_MONTHLY_USAGE_MONTHS
}

/**
 * @param {Record<string, unknown> | null | undefined} planRow
 */
export function resolvePlanBonusUsageMonths(planRow) {
  const raw = Number(planRow?.bonus_usage_months ?? planRow?.bonusUsageMonths)
  if (Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw)
  }
  return 0
}

/**
 * 결제 1회로 부여되는 이용 개월 수.
 * @param {Record<string, unknown> | null | undefined} planRow
 * @param {'monthly' | 'yearly'} billingCycle
 */
export function resolveSubscriptionUsageMonths(planRow, billingCycle) {
  const cycle = normalizeBillingCycle(billingCycle)
  if (cycle === 'monthly') {
    return resolvePlanBaseUsageMonths(planRow) + resolvePlanBonusUsageMonths(planRow)
  }
  if (isLegacyDerivedAnnualCharge(planRow, cycle)) {
    return ANNUAL_USAGE_MONTHS
  }
  return resolvePlanBaseUsageMonths(planRow) + resolvePlanBonusUsageMonths(planRow)
}

/**
 * @param {Record<string, unknown> | null | undefined} planRow
 */
function resolveVatOptions(planRow) {
  return {
    applyVat: planRow?.apply_vat !== false,
    vatRate: planRow?.vat_rate != null ? Number(planRow.vat_rate) : undefined,
  }
}

/**
 * 요금제 행 + 결제 주기 → 청구 금액(VAT 포함 총액 기준).
 * @param {Record<string, unknown> | null | undefined} planRow
 * @param {'monthly' | 'yearly' | string} billingCycle
 */
export function resolvePlanPaymentAmountsFromRow(planRow, billingCycle) {
  const cycle = normalizeBillingCycle(billingCycle)
  const vatOpts = resolveVatOptions(planRow ?? {})

  if (cycle === 'yearly' && !isLegacyDerivedAnnualCharge(planRow, cycle)) {
    const total = resolveIndependentPlanTotal(planRow)
    const split = splitVatInclusiveTotal(total, vatOpts)
    return { billingCycle: cycle, ...split }
  }

  if (cycle === 'yearly') {
    const annual = computeAnnualAmounts(resolveMonthlyConfiguredTotal(planRow), vatOpts)
    return {
      billingCycle: cycle,
      totalAmount: annual.annualTotal,
      supplyAmount: annual.supplyAmount,
      vatAmount: annual.vatAmount,
    }
  }

  if (normalizePlanCycle(planRow?.cycle) === 'yearly') {
    throw new Error('invalid_monthly_charge_for_yearly_plan_row')
  }

  const split = splitVatInclusiveTotal(resolveMonthlyConfiguredTotal(planRow), vatOpts)
  return { billingCycle: cycle, ...split }
}

/**
 * 관리자 미리보기: 월간 요금제에 대한 레거시 파생 연간(월×10) — 신규 독립 연간 요금제와 별개.
 * @param {number} monthlyTotal
 * @param {{ applyVat?: boolean; vatRate?: number }} [vatOpts]
 */
export function previewLegacyDerivedAnnual(monthlyTotal, vatOpts = {}) {
  const a = computeAnnualAmounts(monthlyTotal, vatOpts)
  return {
    totalAmount: a.annualTotal,
    regularTotalAmount: a.regularTotal,
    discountAmount: a.annualDiscount,
    supplyAmount: a.supplyAmount,
    vatAmount: a.vatAmount,
    usageMonths: a.usageMonths,
    paidMonths: a.paidMonths,
    legacyDerived: true,
  }
}

/**
 * @param {unknown} raw
 */
export function parsePlanUsageMonths(raw, fieldName) {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
  if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n)) {
    throw new Error(fieldName === 'bonus' ? 'invalid_bonus_usage_months' : 'invalid_base_usage_months')
  }
  if (fieldName === 'base' && n < 1) {
    throw new Error('invalid_base_usage_months')
  }
  if (fieldName === 'bonus' && n < 0) {
    throw new Error('invalid_bonus_usage_months')
  }
  return n
}

/**
 * @param {unknown} raw
 * @returns {'monthly' | 'yearly'}
 */
export function parsePlanCycleInput(raw) {
  const cycle = normalizePlanCycle(raw)
  if (cycle !== 'monthly' && cycle !== 'yearly') {
    throw new Error('invalid_plan_cycle')
  }
  return cycle
}