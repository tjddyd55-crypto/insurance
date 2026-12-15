import {
  DEFAULT_REFERRAL_DISCOUNT_PER_USER,
  resolveReferralDiscountPerUser,
  computeBillingPayment,
  splitVatInclusiveTotal,
} from '../lib/billingAmounts.js'
import {
  resolvePlanPaymentAmountsFromRow,
  resolveSubscriptionUsageMonths,
} from '../billing/independentPlanPolicy.js'
import { randomUUID } from 'node:crypto'
import { INSURANCE_BASIC_PLAN_CODE, isInsuranceBillingEnabled } from './config.js'
import {
  assertUserBillingPromotionNotAlreadyUsed,
  loadLatestBillingPromotionBenefitEnd,
  lockUserBillingPromotionScope,
  reserveBillingPromotionUsage,
} from './billingPromotionRedemptionPolicy.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { resolveBillingPlanForUser } from '../billing/planResolver.js'
import { resolveChargePlanCodeForUser, resolvePromotionPlanCodeForUser } from '../billing/gaPlanAssignment.js'
import { resolveTenantByGaId } from '../lib/crmPlatformMeta.js'
import { assertNoActivePendingInsurancePayment } from './pendingPaymentPolicy.js'
import { resolveNextPeriodEnd, addCalendarMonthsKst as addMonths } from './billingPeriodDate.js'
import { isTrialPeriodActiveKst } from './subscriptionEntitlementPolicy.js'
import {
  computeFreeMonthsPromotionEndAt,
  resolvePromotionApplyTargetStatus,
  resolvePromotionExtensionBaseDate,
} from './promotionPeriodExtension.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 * @param {number | null | undefined} gaId
 */
export async function resolveTenantIdForUser(executor, userId, gaId) {
  if (gaId != null && Number.isFinite(Number(gaId))) {
    const tenant = await resolveTenantByGaId(executor, Number(gaId))
    if (tenant?.id != null) {
      return Number(tenant.id)
    }
  }
  const r = await systemQuery(
    executor,
    `
    SELECT um.tenant_id
    FROM user_memberships um
    WHERE um.user_id = $1
    ORDER BY um.created_at ASC NULLS LAST, um.id ASC
    LIMIT 1
    `,
    [userId],
  )
  const tenantId = r.rows[0]?.tenant_id
  return tenantId == null ? null : Number(tenantId)
}

/**
 * 신규 가입자 billing_subscriptions bootstrap — pending_payment
 *
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string; gaId: number | null }} params
 */
export async function bootstrapInsuranceBillingSubscriptionOnSignup(client, { userId, gaId }) {
  if (!isInsuranceBillingEnabled()) {
    return null
  }
  const existing = await systemQuery(
    client,
    `SELECT id, status FROM billing_subscriptions WHERE user_id = $1 LIMIT 1`,
    [userId],
  )
  if (existing.rowCount > 0) {
    return existing.rows[0]
  }
  const tenantId = await resolveTenantIdForUser(client, userId, gaId)
  const resolvedPlan = await resolveBillingPlanForUser(client, userId)
  const ins = await systemQuery(
    client,
    `
    INSERT INTO billing_subscriptions (
      user_id, tenant_id, plan_code, status, billing_cycle, created_at, updated_at
    )
    VALUES ($1, $2, $3, 'pending_payment', 'monthly', NOW(), NOW())
    RETURNING id, status, plan_code
    `,
    [userId, tenantId, resolvedPlan.planCode],
  )
  await recordBillingEvent(client, {
    tenantId,
    userId,
    eventType: 'subscription.pending_payment.created',
    payload: { planCode: resolvedPlan.planCode },
  })
  return ins.rows[0]
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ referrerUserId: string; referredUserId: string; referralCode: string; tenantId?: number | null }} params
 */
export async function createBillingReferralPending(client, params) {
  const { referrerUserId, referredUserId, referralCode, tenantId = null } = params
  const dup = await systemQuery(
    client,
    `SELECT id FROM billing_referrals WHERE referred_user_id = $1 LIMIT 1`,
    [referredUserId],
  )
  if (dup.rowCount > 0) {
    return dup.rows[0]
  }
  const ins = await systemQuery(
    client,
    `
    INSERT INTO billing_referrals (
      referrer_user_id, referred_user_id, referred_tenant_id, referral_code, status, created_at
    )
    VALUES ($1, $2, $3, $4, 'pending', NOW())
    RETURNING id, status
    `,
    [referrerUserId, referredUserId, tenantId, referralCode],
  )
  await recordBillingEvent(client, {
    tenantId,
    userId: referredUserId,
    eventType: 'referral.pending.created',
    payload: { referrerUserId, referralCode },
  })
  return ins.rows[0]
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 */
export async function backfillLegacyActiveSubscriptions(executor) {
  const r = await systemQuery(
    executor,
    `
    INSERT INTO billing_subscriptions (user_id, tenant_id, plan_code, status, billing_cycle, created_at, updated_at)
    SELECT
      u.id,
      (
        SELECT um.tenant_id
        FROM user_memberships um
        WHERE um.user_id = u.id
        ORDER BY um.id ASC
        LIMIT 1
      ),
      $1,
      'legacy_active',
      'monthly',
      NOW(),
      NOW()
    FROM users u
    WHERE u.is_deleted = false
      AND u.role = 'USER'
      AND NOT EXISTS (
        SELECT 1 FROM billing_subscriptions bs WHERE bs.user_id = u.id
      )
    RETURNING user_id
    `,
    [INSURANCE_BASIC_PLAN_CODE],
  )
  return r.rowCount ?? 0
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string; tenantId?: number | null; eventType: string; payload?: object }} params
 */
export async function recordBillingEvent(client, params) {
  await systemQuery(
    client,
    `
    INSERT INTO billing_events (tenant_id, user_id, event_type, payload_json, created_at)
    VALUES ($1, $2, $3, $4::jsonb, NOW())
    `,
    [
      params.tenantId ?? null,
      params.userId,
      params.eventType,
      JSON.stringify(params.payload ?? {}),
    ],
  )
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} userId
 */
export async function getBillingReferralForUser(executor, userId) {
  const r = await systemQuery(
    executor,
    `
    SELECT id, referrer_user_id, referral_code, status, created_at, qualified_at
    FROM billing_referrals
    WHERE referred_user_id = $1
    LIMIT 1
    `,
    [userId],
  )
  return r.rows[0] ?? null
}

/**
 * @param {import('pg').PoolClient} client
 * @param {string} referredUserId
 */
export async function qualifyBillingReferralOnPaidPayment(client, referredUserId) {
  const r = await systemQuery(
    client,
    `
    UPDATE billing_referrals
    SET status = 'active_paid', qualified_at = NOW()
    WHERE referred_user_id = $1
      AND status = 'pending'
    RETURNING id, referrer_user_id
    `,
    [referredUserId],
  )
  return r.rows[0] ?? null
}

/**
 * 추천인 유료 가입자 수 기준 할인 스냅샷 기록 (1차 mock 결제 시 referrer 측)
 *
 * @param {import('pg').PoolClient} client
 * @param {string} referrerUserId
 * @param {number | null | undefined} appliedPaymentId
 */
export async function recordReferrerDiscountSnapshot(client, referrerUserId, appliedPaymentId = null) {
  const count = await countActivePaidReferrals(client, referrerUserId)
  const subR = await systemQuery(
    client,
    `
    SELECT s.id, bp.monthly_total, bp.amount, bp.referral_discount_unit_supply_amount
    FROM billing_subscriptions s
    LEFT JOIN billing_plans bp ON bp.code = s.plan_code
    WHERE s.user_id = $1
    LIMIT 1
    `,
    [referrerUserId],
  )
  const discountAmount = calculateReferrerDiscountAmount(
    count,
    resolveMonthlyConfiguredTotal(subR.rows[0] ?? {}),
    resolveReferralDiscountPerUser(subR.rows[0] ?? {}),
  )
  const subscriptionId = subR.rows[0]?.id ?? null
  const billingPeriod = new Date().toISOString().slice(0, 7)

  await systemQuery(
    client,
    `
    INSERT INTO billing_referral_discounts (
      referrer_user_id, subscription_id, billing_period,
      active_paid_referral_count, discount_amount, applied_payment_id, created_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, NOW())
    `,
    [referrerUserId, subscriptionId, billingPeriod, count, discountAmount, appliedPaymentId],
  )

  await recordBillingEvent(client, {
    userId: referrerUserId,
    eventType: 'referral.discount.snapshot',
    payload: { activePaidReferralCount: count, discountAmount, billingPeriod },
  })

  return { activePaidReferralCount: count, discountAmount }
}

/**
 * @param {object | null | undefined} subscription
 */
export function isTrialExpiredSubscription(subscription) {
  if (!subscription) {
    return false
  }
  const status = String(subscription.status ?? '').trim().toLowerCase()
  if (status !== 'trialing' && status !== 'trial') {
    return false
  }
  const endsAtRaw = subscription.trial_ends_at ?? subscription.current_period_end
  if (!endsAtRaw) {
    return false
  }
  return !isTrialPeriodActiveKst(endsAtRaw)
}

/**
 * trialing 만료 시 expired 로 전환 (조회 시 lazy sync)
 *
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {object | null | undefined} subscription
 */
export async function syncSubscriptionTrialExpiry(executor, subscription) {
  if (!subscription?.id) {
    return subscription ?? null
  }
  if (!isTrialExpiredSubscription(subscription)) {
    return subscription
  }

  await systemQuery(
    executor,
    `
    UPDATE billing_subscriptions
    SET status = 'expired', updated_at = NOW()
    WHERE id = $1
      AND status IN ('trialing', 'trial')
    `,
    [subscription.id],
  )

  await recordBillingEvent(executor, {
    tenantId: subscription.tenant_id ?? null,
    userId: subscription.user_id,
    eventType: 'subscription.trial.expired',
    payload: {
      trialEndsAt: new Date(subscription.trial_ends_at ?? subscription.current_period_end).toISOString(),
    },
  })

  return { ...subscription, status: 'expired' }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {string} referrerUserId
 */
export async function countActivePaidReferrals(executor, referrerUserId) {
  const r = await systemQuery(
    executor,
    `
    SELECT COUNT(*)::int AS count
    FROM billing_referrals
    WHERE referrer_user_id = $1
      AND status = 'active_paid'
    `,
    [referrerUserId],
  )
  return Number(r.rows[0]?.count ?? 0)
}

/**
 * 추천 할인: active_paid referral 1명당 매월 1,000원. 상한 = 그 달 최종 결제 기준금액(고정 상한 없음).
 *
 * @param {number} activePaidReferralCount
 * @param {number} [configuredTotal] 미지정 시 상한 없이 raw 할인
 */
export function calculateReferrerDiscountAmount(activePaidReferralCount, configuredTotal, referralDiscountPerUser) {
  const count = Math.max(0, Math.round(Number(activePaidReferralCount) || 0))
  const perUser =
    referralDiscountPerUser == null ? DEFAULT_REFERRAL_DISCOUNT_PER_USER : Math.max(0, Math.round(Number(referralDiscountPerUser) || 0))
  const raw = count * perUser
  if (configuredTotal == null) return raw
  return computeBillingPayment({ configuredTotal, activeReferralCount: count, referralDiscountPerUser: perUser })
    .appliedReferralDiscount
}

/**
 * @param {object} plan
 * @param {string} billingCycle
 */
export function resolvePlanPaymentAmounts(plan, billingCycle) {
  return resolvePlanPaymentAmountsFromRow(plan, billingCycle)
}

/**
 * 서버 SSOT: 설정 최종금액 → 추천 할인(현재 active_paid 수) → 실제 결제금액 → 공급가/VAT 역산.
 * 월 결제·프로모션 미사용일 때만 추천 할인 적용(연 결제·쿠폰 결제는 기존 금액 경로 유지).
 *
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ userId: string; plan: object; billingCycle: string; applyReferral?: boolean }} params
 */
export async function resolveReferralAdjustedPlanAmounts(executor, params) {
  const base = resolvePlanPaymentAmounts(params.plan, params.billingCycle)
  const referralEnabled =
    params.applyReferral !== false &&
    base.billingCycle === 'monthly' &&
    params.plan?.allows_referral_discount !== false
  const activeReferralCount =
    referralEnabled && params.userId ? await countActivePaidReferrals(executor, params.userId) : 0
  const calc = computeBillingPayment({
    configuredTotal: base.totalAmount,
    activeReferralCount,
    referralEnabled,
    referralDiscountPerUser: resolveReferralDiscountPerUser(params.plan),
    applyVat: params.plan?.apply_vat !== false,
    vatRate: params.plan?.vat_rate != null ? Number(params.plan.vat_rate) : undefined,
  })
  return {
    billingCycle: base.billingCycle,
    baseAmount: base.totalAmount,
    baseSupplyAmount: base.supplyAmount,
    baseVatAmount: base.vatAmount,
    ...calc,
    totalAmount: calc.paymentTotal,
  }
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string; billingCycle?: string; planCode?: string; promotionCode?: string | null }} params
 */
export async function createPendingInsurancePayment(client, params) {
  const userId = String(params.userId ?? '').trim()
  const billingCycle = String(params.billingCycle ?? 'monthly').trim().toLowerCase() === 'yearly' ? 'yearly' : 'monthly'
  const requestedPlan = String(params.planCode ?? '').trim()
  const planCode =
    billingCycle === 'yearly'
      ? await resolveChargePlanCodeForUser(client, userId, billingCycle)
      : requestedPlan || (await resolveChargePlanCodeForUser(client, userId, billingCycle))

  const subR = await systemQuery(
    client,
    `SELECT id, tenant_id, status, plan_code FROM billing_subscriptions WHERE user_id = $1 LIMIT 1`,
    [userId],
  )
  const sub = subR.rows[0]
  if (!sub) {
    throw new Error('subscription_not_found')
  }

  const planR = await systemQuery(
    client,
    `
    SELECT code, amount, apply_vat, vat_rate, allows_referral_discount, referral_discount_unit_supply_amount,
           monthly_total, yearly_total, monthly_price, yearly_price, is_active, cycle,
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
  const subscriptionPlanCode = String(sub.plan_code ?? '').trim()
  if (!plan.is_active && subscriptionPlanCode !== planCode) {
    throw new Error('plan_not_found')
  }

  await assertNoActivePendingInsurancePayment(client, userId)

  const promotionCode = params.promotionCode ? String(params.promotionCode).trim() : null
  let totalAmount
  let supplyAmount
  let vatAmount
  if (promotionCode) {
    const { validateInsurancePromotionCode } = await import('./promotionService.js')
    const { resolveCheckoutChargeAmounts } = await import('./checkoutQuoteService.js')
    const promotionPlanCode = await resolvePromotionPlanCodeForUser(client, userId, { explicitPlanCode: planCode })
    const validated = await validateInsurancePromotionCode(client, {
      code: promotionCode,
      planCode,
      promotionPlanCode,
      billingCycle,
      userId,
    })
    if (!validated.valid) {
      throw new Error('promotion_invalid')
    }
    if (validated.type === 'free_months') {
      throw new Error('promotion_requires_apply_path')
    }
    const amounts = resolveCheckoutChargeAmounts(plan, billingCycle, {
      discountAmount: validated.discountAmount,
      finalAmount: validated.finalAmount,
    })
    totalAmount = amounts.totalAmount
    supplyAmount = amounts.supplyAmount
    vatAmount = amounts.vatAmount
  } else {
    const amounts = await resolveReferralAdjustedPlanAmounts(client, { userId, plan, billingCycle })
    totalAmount = amounts.totalAmount
    supplyAmount = amounts.supplyAmount
    vatAmount = amounts.vatAmount
  }

  const refR = await systemQuery(
    client,
    `SELECT referral_code FROM billing_referrals WHERE referred_user_id = $1 LIMIT 1`,
    [userId],
  )
  const referralCode = refR.rows[0]?.referral_code ? String(refR.rows[0].referral_code) : null

  const payIns = await systemQuery(
    client,
    `
    INSERT INTO billing_payments (
      tenant_id, user_id, subscription_id, provider, provider_payment_key, order_id,
      plan_code, billing_cycle, promotion_code, referral_code,
      amount, vat_amount, total_amount, status, created_at, updated_at
    )
    VALUES ($1, $2, $3, 'mock', $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', NOW(), NOW())
    RETURNING id
    `,
    [
      sub.tenant_id,
      userId,
      sub.id,
      `mock_req_${randomUUID()}`,
      `onefc_ib_mock_${randomUUID().replace(/-/g, '')}`,
      planCode,
      billingCycle,
      promotionCode,
      referralCode,
      supplyAmount,
      vatAmount,
      totalAmount,
    ],
  )

  await recordBillingEvent(client, {
    tenantId: sub.tenant_id,
    userId,
    eventType: 'payment.request.created',
    payload: {
      paymentId: payIns.rows[0]?.id,
      billingCycle,
      planCode,
      totalAmount,
    },
  })

  return {
    paymentId: Number(payIns.rows[0]?.id),
    status: 'pending',
    subscriptionStatus: sub.status,
    totalAmount,
  }
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ paymentId: number | string; adminUserId?: string | null; source?: string }} params
 */
export async function finalizeInsurancePaymentAsPaid(client, params) {
  const paymentId = Number(params.paymentId)
  if (!Number.isFinite(paymentId) || paymentId <= 0) {
    throw new Error('invalid_payment_id')
  }

  const payR = await systemQuery(
    client,
    `
    SELECT *
    FROM billing_payments
    WHERE id = $1
    FOR UPDATE
    `,
    [paymentId],
  )
  const payment = payR.rows[0]
  if (!payment) {
    throw new Error('payment_not_found')
  }
  if (String(payment.status) !== 'pending') {
    throw new Error('payment_not_pending')
  }

  const userId = String(payment.user_id)
  const billingCycle = String(payment.billing_cycle ?? 'monthly').trim().toLowerCase() === 'yearly' ? 'yearly' : 'monthly'
  const planCode = String(payment.plan_code ?? INSURANCE_BASIC_PLAN_CODE).trim()
  const periodStart = params.periodAnchor ? new Date(params.periodAnchor) : new Date()
  if (Number.isNaN(periodStart.getTime())) {
    throw new Error('invalid_period_anchor')
  }
  const planForPeriodR = await systemQuery(
    client,
    `
    SELECT code, amount, monthly_total, cycle, base_usage_months, bonus_usage_months
    FROM billing_plans
    WHERE code = $1
    LIMIT 1
    `,
    [planCode],
  )
  const planForPeriod = planForPeriodR.rows[0] ?? {}
  const usageMonths = resolveSubscriptionUsageMonths(planForPeriod, billingCycle)
  const periodEnd = resolveNextPeriodEnd(periodStart, billingCycle, { usageMonths })

  await systemQuery(
    client,
    `
    UPDATE billing_payments
    SET status = 'paid', paid_at = NOW(), updated_at = NOW()
    WHERE id = $1
    `,
    [paymentId],
  )

  await systemQuery(
    client,
    `
    UPDATE billing_subscriptions
    SET
      status = 'active_paid',
      plan_code = $2,
      billing_cycle = $3,
      pending_billing_cycle = NULL,
      current_period_start = $4,
      current_period_end = $5,
      next_billing_at = $5,
      renewal_retry_count = 0,
      last_renewal_failed_at = NULL,
      next_renewal_retry_at = NULL,
      updated_at = NOW()
    WHERE user_id = $1
    `,
    [userId, planCode, billingCycle, periodStart.toISOString(), periodEnd.toISOString()],
  )

  const qualified = await qualifyBillingReferralOnPaidPayment(client, userId)
  let referrerDiscount = null
  if (qualified?.referrer_user_id) {
    referrerDiscount = await recordReferrerDiscountSnapshot(
      client,
      String(qualified.referrer_user_id),
      paymentId,
    )
  }

  const eventType =
    params.source === 'admin'
      ? 'payment.admin.approved'
      : params.source === 'renewal'
        ? 'payment.renewal.completed'
        : params.source === 'toss'
          ? 'payment.toss.completed'
          : 'payment.mock.completed'
  await recordBillingEvent(client, {
    tenantId: payment.tenant_id,
    userId,
    eventType,
    payload: {
      paymentId,
      billingCycle,
      totalAmount: Number(payment.total_amount ?? 0),
      adminUserId: params.adminUserId ?? null,
      referralQualified: Boolean(qualified),
      promotionCode: payment.promotion_code ?? null,
    },
  })

  // amount_off / percent_off 는 결제 성공 시에만 소진 (free_months 는 apply 경로)
  if (payment.promotion_code && params.source !== 'renewal') {
    const { redeemDiscountPromotionOnPaidPayment } = await import('./redeemDiscountPromotion.js')
    const planR = await systemQuery(
      client,
      `
      SELECT amount, apply_vat, vat_rate, monthly_total, yearly_total, monthly_price, yearly_price
      FROM billing_plans WHERE code = $1 LIMIT 1
      `,
      [planCode],
    )
    const base = resolvePlanPaymentAmounts(planR.rows[0] ?? {}, billingCycle)
    const paidTotal = Number(payment.total_amount ?? 0)
    await redeemDiscountPromotionOnPaidPayment(client, {
      userId,
      paymentId,
      promotionCode: payment.promotion_code,
      discountAmount: Math.max(0, base.totalAmount - paidTotal),
      finalAmount: paidTotal,
      billingCycle,
    })
  }

  return {
    paymentId,
    subscriptionStatus: 'active_paid',
    totalAmount: Number(payment.total_amount ?? 0),
    referralQualified: Boolean(qualified),
    referrerDiscount,
  }
}

/**
 * @param {import('pg').PoolClient} client
 * @param {number | string} paymentId
 * @param {string} adminUserId
 */
export async function approveInsurancePaymentAdmin(client, paymentId, adminUserId) {
  return finalizeInsurancePaymentAsPaid(client, {
    paymentId,
    adminUserId: String(adminUserId ?? '').trim() || null,
    source: 'admin',
  })
}

/**
 * @param {import('pg').PoolClient} client
 * @param {number | string} paymentId
 * @param {string} adminUserId
 * @param {string | null | undefined} cancelReason
 */
export async function cancelInsurancePaymentAdmin(client, paymentId, adminUserId, cancelReason = null) {
  const id = Number(paymentId)
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('invalid_payment_id')
  }

  const payR = await systemQuery(
    client,
    `
    SELECT id, user_id, tenant_id, status
    FROM billing_payments
    WHERE id = $1
    FOR UPDATE
    `,
    [id],
  )
  const payment = payR.rows[0]
  if (!payment) {
    throw new Error('payment_not_found')
  }
  if (String(payment.status) !== 'pending') {
    throw new Error('payment_not_pending')
  }

  const reason = cancelReason ? String(cancelReason).trim() : null

  await systemQuery(
    client,
    `
    UPDATE billing_payments
    SET
      status = 'canceled',
      canceled_at = NOW(),
      cancel_reason = $2,
      updated_at = NOW()
    WHERE id = $1
    `,
    [id, reason],
  )

  await recordBillingEvent(client, {
    tenantId: payment.tenant_id,
    userId: payment.user_id,
    eventType: 'payment.admin.canceled',
    payload: {
      paymentId: id,
      adminUserId: String(adminUserId ?? '').trim() || null,
      cancelReason: reason,
    },
  })

  return {
    paymentId: id,
    status: 'canceled',
  }
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string; billingCycle?: string; planCode?: string }} params
 */
export async function completeMockInsurancePayment(client, params) {
  const created = await createPendingInsurancePayment(client, params)
  return finalizeInsurancePaymentAsPaid(client, {
    paymentId: created.paymentId,
    source: 'mock',
  })
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string; billingCycle?: string; planCode?: string; promotionCode?: string | null }} params
 */
export async function requestInsurancePayment(client, params) {
  return createPendingInsurancePayment(client, params)
}

/**
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string; promotionRow: object; billingCycle?: string; planCode?: string }} params
 */
export async function applyFreeMonthsPromotion(client, params) {
  const userId = String(params.userId ?? '').trim()
  const promo = params.promotionRow
  // 동시 요청 직렬화 → 같은 쿠폰 재등록 검사 (잠금 이후라 중복 적용 불가)
  await lockUserBillingPromotionScope(client, userId)
  await assertUserBillingPromotionNotAlreadyUsed(client, userId, promo?.id)
  const freeMonthsRaw = Number(promo.free_months ?? 0) || 0
  const freeMonths = Math.min(12, Math.max(1, Math.floor(freeMonthsRaw)))
  if (freeMonthsRaw < 1) {
    throw new Error('promotion_free_months_invalid')
  }
  const planCode = String(params.planCode ?? promo.applies_to_plan_code ?? INSURANCE_BASIC_PLAN_CODE).trim()
  const billingCycle = String(params.billingCycle ?? 'monthly').trim().toLowerCase() === 'yearly' ? 'yearly' : 'monthly'

  const now = new Date()

  const subR = await systemQuery(
    client,
    `
    SELECT id, tenant_id, status, trial_started_at, trial_ends_at,
           current_period_start, current_period_end, next_billing_at, promotion_code_id
    FROM billing_subscriptions
    WHERE user_id = $1
    LIMIT 1
    `,
    [userId],
  )
  let sub = subR.rows[0]
  if (!sub) {
    const tenantId = await resolveTenantIdForUser(client, userId, null)
    const ins = await systemQuery(
      client,
      `
      INSERT INTO billing_subscriptions (user_id, tenant_id, plan_code, status, billing_cycle, created_at, updated_at)
      VALUES ($1, $2, $3, 'pending_payment', $4, NOW(), NOW())
      RETURNING id, tenant_id, status, trial_started_at, trial_ends_at,
                current_period_start, current_period_end, next_billing_at
      `,
      [userId, tenantId, planCode, billingCycle],
    )
    sub = ins.rows[0]
  }

  // 이미 등록된 쿠폰 혜택(예약 포함)의 종료 시점도 이어 붙이기 기준에 포함한다.
  const latestBenefitEnd = await loadLatestBillingPromotionBenefitEnd(client, userId)
  const chainSub = { ...sub, promotion_benefit_ends_at: latestBenefitEnd }
  const extensionBaseDate = resolvePromotionExtensionBaseDate(chainSub, now)
  const entitlementEndsAt = computeFreeMonthsPromotionEndAt(chainSub, freeMonths, now)
  const nextStatus = resolvePromotionApplyTargetStatus(sub.status)
  const entitlementEndsAtIso = entitlementEndsAt.toISOString()
  const extensionBaseIso = extensionBaseDate.toISOString()
  const isTrialLike = nextStatus === 'trialing' || nextStatus === 'trial'

  await systemQuery(
    client,
    `
    UPDATE billing_subscriptions
    SET
      status = $2,
      plan_code = $3,
      billing_cycle = $4,
      trial_started_at = CASE
        WHEN $5::boolean THEN COALESCE(trial_started_at, NOW())
        ELSE trial_started_at
      END,
      trial_ends_at = CASE
        WHEN $5::boolean THEN $6::timestamptz
        ELSE trial_ends_at
      END,
      current_period_start = COALESCE(current_period_start, NOW()),
      current_period_end = $6::timestamptz,
      next_billing_at = CASE
        WHEN $5::boolean THEN next_billing_at
        ELSE $6::timestamptz
      END,
      promotion_code_id = $7,
      updated_at = NOW()
    WHERE user_id = $1
    `,
    [userId, nextStatus, planCode, billingCycle, isTrialLike, entitlementEndsAtIso, promo.id],
  )

  await systemQuery(
    client,
    `
    INSERT INTO billing_promotion_redemptions (
      promotion_code_id, user_id, tenant_id, subscription_id,
      redeemed_at, free_starts_at, free_ends_at, discount_snapshot_json
    )
    VALUES ($1, $2, $3, $4, NOW(), $5::timestamptz, $6::timestamptz, $7::jsonb)
    `,
    [
      promo.id,
      userId,
      sub.tenant_id,
      sub.id,
      extensionBaseIso,
      entitlementEndsAtIso,
      JSON.stringify({
        type: promo.type,
        freeMonths,
        code: promo.code,
        extensionBaseAt: extensionBaseIso,
        // 구독에만 남아 있던 이전 쿠폰 흔적을 덮어쓰기 전에 보존 → 같은 쿠폰 재등록 차단에 사용
        previousSubscriptionPromotionCodeId:
          sub.promotion_code_id != null ? String(sub.promotion_code_id) : null,
      }),
    ],
  )

  await reserveBillingPromotionUsage(client, promo.id)

  await recordBillingEvent(client, {
    tenantId: sub.tenant_id,
    userId,
    eventType: 'promotion.free_months.applied',
    payload: {
      code: promo.code,
      freeMonths,
      extensionBaseAt: extensionBaseIso,
      entitlementEndsAt: entitlementEndsAtIso,
      status: nextStatus,
    },
  })

  return {
    status: nextStatus,
    trialEndsAt: entitlementEndsAtIso,
    entitlementEndsAt: entitlementEndsAtIso,
    freeMonths,
    extensionBaseAt: extensionBaseIso,
  }
}

export { addMonths }
