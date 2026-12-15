import { loadLatestBillingPromotionBenefitEnd } from './billingPromotionRedemptionPolicy.js'
/**
 * Checkout quote SSOT — 화면 표시 금액과 Toss 청구액을 같은 계산으로 맞춤.
 * 쿠폰 엔진(validateInsurancePromotionCode) 재사용. 신규 coupon system 금지.
 */

import { INSURANCE_BASIC_PLAN_CODE } from './config.js'
import { resolveNextPeriodEnd } from './billingPeriodDate.js'
import {
  resolveChargePlanCodeForUser,
  resolvePromotionPlanCodeForUser,
} from '../billing/gaPlanAssignment.js'
import { resolveSubscriptionUsageMonths } from '../billing/independentPlanPolicy.js'
import { resolvePlanPaymentAmounts, resolveReferralAdjustedPlanAmounts } from './subscriptionLifecycle.js'
import { splitVatInclusiveTotal } from '../lib/billingAmounts.js'
import { validateInsurancePromotionCode } from './promotionService.js'
import {
  computeFreeMonthsPromotionEndAt,
  resolvePromotionExtensionBaseDate,
} from './promotionPeriodExtension.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

/**
 * 할인 후 총액 → 공급가/VAT 분해 (VAT 포함 총액 기준, 10% 가정).
 * @param {number} totalAmount
 */
export function splitInclusiveTotalAmount(totalAmount, opts = {}) {
  return splitVatInclusiveTotal(totalAmount, opts)
}

/**
 * @param {object | null | undefined} plan
 * @param {'monthly' | 'yearly'} billingCycle
 * @param {{ discountAmount?: number; finalAmount?: number } | null} promo
 */
export function resolveCheckoutChargeAmounts(plan, billingCycle, promo = null) {
  const base = resolvePlanPaymentAmounts(
    plan ?? {
      monthly_total: 8800,
      yearly_total: 88000,
      monthly_price: 8000,
      yearly_price: 80000,
    },
    billingCycle,
  )
  const discountAmount = Math.max(0, Math.min(base.totalAmount, Math.round(Number(promo?.discountAmount ?? 0) || 0)))
  const finalFromPromo =
    promo?.finalAmount != null && Number.isFinite(Number(promo.finalAmount))
      ? Math.max(0, Math.round(Number(promo.finalAmount)))
      : base.totalAmount - discountAmount
  const finalAmount = Math.max(0, Math.min(base.totalAmount, finalFromPromo))
  // 월 결제는 관리자 요금제 VAT 설정(apply_vat/vat_rate)을 따른다. 연 결제는 기존 10% 분해 유지.
  const vatOpts =
    billingCycle === 'monthly' && plan
      ? { applyVat: plan.apply_vat !== false, vatRate: plan.vat_rate != null ? Number(plan.vat_rate) : undefined }
      : {}
  const split = splitInclusiveTotalAmount(finalAmount, vatOpts)
  return {
    baseAmount: base.totalAmount,
    baseSupplyAmount: base.supplyAmount,
    baseVatAmount: base.vatAmount,
    discountAmount: base.totalAmount - finalAmount,
    ...split,
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{
 *   userId: string
 *   billingCycle?: string
 *   planCode?: string
 *   promotionCode?: string | null
 * }} params
 */
export async function buildCheckoutQuote(executor, params) {
  const userId = String(params.userId ?? '').trim()
  const billingCycle =
    String(params.billingCycle ?? 'monthly').trim().toLowerCase() === 'yearly' ? 'yearly' : 'monthly'
  const promotionCodeRaw = String(params.promotionCode ?? '').trim()
  const explicitPlanCode = String(params.planCode ?? params.plan_code ?? '').trim()
  const promotionPlanCode = userId
    ? await resolvePromotionPlanCodeForUser(executor, userId, { explicitPlanCode })
    : explicitPlanCode || INSURANCE_BASIC_PLAN_CODE
  let planCode = explicitPlanCode || INSURANCE_BASIC_PLAN_CODE
  if (userId && (billingCycle === 'yearly' || !explicitPlanCode)) {
    planCode = await resolveChargePlanCodeForUser(executor, userId, billingCycle)
  }

  const planR = await systemQuery(
    executor,
    `
    SELECT code, name, amount, apply_vat, vat_rate, allows_referral_discount, referral_discount_unit_supply_amount,
           monthly_price, monthly_vat, monthly_total,
           yearly_price, yearly_vat, yearly_total, currency, is_active, cycle,
           base_usage_months, bonus_usage_months
    FROM billing_plans
    WHERE code = $1
    LIMIT 1
    `,
    [planCode],
  )
  const plan = planR.rows[0]
  if (!plan) {
    throw new Error('plan_not_found')
  }
  // 비활성 요금제: 신규 견적/신규 선택 제외. 이미 이 요금제를 쓰는 기존 구독(유지/갱신)만 허용 — Toss/lifecycle 과 같은 규칙.
  if (plan.is_active === false) {
    const curSubR = userId
      ? await systemQuery(executor, `SELECT plan_code FROM billing_subscriptions WHERE user_id = $1 LIMIT 1`, [userId])
      : { rows: [] }
    if (String(curSubR.rows[0]?.plan_code ?? '').trim() !== planCode) {
      throw new Error('plan_not_found')
    }
  }

  let coupon = null
  let promoValidate = null
  if (promotionCodeRaw) {
    promoValidate = await validateInsurancePromotionCode(executor, {
      code: promotionCodeRaw,
      planCode,
      promotionPlanCode,
      billingCycle,
      userId,
    })
    if (!promoValidate.valid) {
      return {
        valid: false,
        planCode,
        planName: String(plan.name ?? planCode),
        billingCycle,
        baseAmount: resolvePlanPaymentAmounts(plan, billingCycle).totalAmount,
        discountAmount: 0,
        todayChargeAmount: resolvePlanPaymentAmounts(plan, billingCycle).totalAmount,
        nextChargeAmount: resolvePlanPaymentAmounts(plan, billingCycle).totalAmount,
        nextBillingAt: resolveNextPeriodEnd(new Date(), billingCycle).toISOString(),
        coupon: null,
        message: promoValidate.message ?? '사용할 수 없는 쿠폰입니다.',
        errorCode: promoValidate.errorCode ?? 'promotion_invalid',
        summaryMessage: promoValidate.message ?? '사용할 수 없는 쿠폰입니다.',
        benefitKind: null,
      }
    }
    coupon = {
      code: promoValidate.code,
      type: promoValidate.type,
      freeMonths: promoValidate.freeMonths ?? null,
      discountAmount: Number(promoValidate.discountAmount ?? 0),
      finalAmount: Number(promoValidate.finalAmount ?? 0),
      message: promoValidate.message ?? null,
    }
  }

  const subR = userId
    ? await systemQuery(
        executor,
        `
        SELECT status, trial_ends_at, current_period_end, next_billing_at
        FROM billing_subscriptions
        WHERE user_id = $1
        LIMIT 1
        `,
        [userId],
      )
    : { rows: [] }
  const subscription = subR.rows[0] ?? null

  const amounts = resolveCheckoutChargeAmounts(plan, billingCycle, coupon)
  const type = coupon?.type ? String(coupon.type) : null
  const isFreeMonths = type === 'free_months'
  const now = new Date()
  const usageMonths = resolveSubscriptionUsageMonths(plan, billingCycle)
  let nextBillingAt = resolveNextPeriodEnd(now, billingCycle, { usageMonths }).toISOString()
  let nextChargeAmount = resolvePlanPaymentAmounts(plan, billingCycle).totalAmount
  let todayChargeAmount = amounts.totalAmount
  let benefitKind = 'none'
  let summaryMessage = ''

  if (isFreeMonths && coupon?.freeMonths) {
    benefitKind = 'free_months'
    todayChargeAmount = 0
    // 실제 적용(applyFreeMonthsPromotion)과 같은 기준: 등록된 쿠폰 혜택(예약 포함) 종료 시점도 이어 붙인다.
    const latestBenefitEnd = userId ? await loadLatestBillingPromotionBenefitEnd(executor, userId) : null
    const chainSub = subscription || latestBenefitEnd ? { ...(subscription ?? {}), promotion_benefit_ends_at: latestBenefitEnd } : null
    const entitlementEnd = computeFreeMonthsPromotionEndAt(chainSub, coupon.freeMonths, now)
    nextBillingAt = entitlementEnd.toISOString()
    nextChargeAmount = resolvePlanPaymentAmounts(plan, billingCycle).totalAmount
    const hasFutureEntitlement =
      Boolean(chainSub) &&
      resolvePromotionExtensionBaseDate(chainSub, now).getTime() > now.getTime()
    summaryMessage = hasFutureEntitlement
      ? `쿠폰 적용 시 현재 이용기간 종료 후 ${coupon.freeMonths}개월이 추가되어 ${entitlementEnd.toLocaleDateString('ko-KR')}까지 이용할 수 있습니다.`
      : `오늘 결제는 없고 ${coupon.freeMonths}개월 무료 이용 후 ${nextChargeAmount.toLocaleString('ko-KR')}원이 자동결제됩니다.`
  } else if (amounts.discountAmount > 0) {
    benefitKind = type === 'percent_off' ? 'percent_off' : 'amount_off'
    summaryMessage =
      todayChargeAmount === 0
        ? '오늘 결제금액은 0원입니다. 다음 결제일부터 정상 요금이 자동결제됩니다.'
        : `오늘 ${todayChargeAmount.toLocaleString('ko-KR')}원이 결제되고 다음 결제일부터 ${nextChargeAmount.toLocaleString('ko-KR')}원이 자동결제됩니다.`
  } else {
    summaryMessage = `오늘 ${todayChargeAmount.toLocaleString('ko-KR')}원이 결제되고 다음 결제일부터 매월(또는 매년) 자동결제됩니다.`
  }

  // 추천 할인(쿠폰 미사용 결제에만): 서버 SSOT 와 동일 계산으로 표시
  let referralDiscountAmount = 0
  let activeReferralCount = 0
  let referralAmounts = null
  if (!coupon && userId) {
    referralAmounts = await resolveReferralAdjustedPlanAmounts(executor, { userId, plan, billingCycle })
    activeReferralCount = referralAmounts.activeReferralCount
    referralDiscountAmount = referralAmounts.appliedReferralDiscount
    if (referralDiscountAmount > 0) {
      todayChargeAmount = referralAmounts.paymentTotal
      nextChargeAmount = referralAmounts.paymentTotal
      benefitKind = 'referral'
      summaryMessage =
        todayChargeAmount === 0
          ? `추천 할인 ${referralDiscountAmount.toLocaleString('ko-KR')}원 적용으로 오늘 결제금액은 0원입니다.`
          : `추천 할인 ${referralDiscountAmount.toLocaleString('ko-KR')}원이 적용되어 오늘 ${todayChargeAmount.toLocaleString('ko-KR')}원이 결제됩니다.`
    }
  }

  return {
    valid: true,
    planCode,
    planName: String(plan.name ?? planCode),
    billingCycle,
    baseAmount: amounts.baseAmount,
    baseSupplyAmount: amounts.baseSupplyAmount,
    baseVatAmount: amounts.baseVatAmount,
    discountAmount: isFreeMonths ? amounts.baseAmount : amounts.discountAmount + referralDiscountAmount,
    referralDiscountAmount,
    activeReferralCount,
    todayChargeAmount,
    todaySupplyAmount: isFreeMonths ? 0 : referralDiscountAmount > 0 ? referralAmounts.supplyAmount : amounts.supplyAmount,
    todayVatAmount: isFreeMonths ? 0 : referralDiscountAmount > 0 ? referralAmounts.vatAmount : amounts.vatAmount,
    nextChargeAmount,
    nextBillingAt,
    coupon,
    message: coupon?.message ?? null,
    errorCode: null,
    summaryMessage,
    benefitKind,
  }
}
