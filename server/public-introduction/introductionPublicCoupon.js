import { normalizePromotionCode } from '../promotions/promotionCode.js'
import { findPromotionCodeByNormalized, validatePromotionCode } from '../promotions/promotionService.js'

export const DEFAULT_INTRO_PUBLIC_COUPON_CODE = 'U7YLYCNU'

/**
 * promotion_codes 무료 이용 혜택(할인 유형 first_month_free + duration_months).
 *
 * @param {import('../promotions/promotionService.js').PromotionCodeRow | null | undefined} promo
 */
export function isIntroPublicFreeMonthsPromotion(promo) {
  if (!promo) return false
  if (promo.discountType !== 'first_month_free') return false
  const months = Number(promo.durationMonths)
  return Number.isFinite(months) && months >= 1
}

/**
 * @param {number} freeMonths
 */
export function buildIntroCouponTitle(freeMonths) {
  const n = Math.max(1, Math.floor(freeMonths))
  return `${n}개월 무료 쿠폰`
}

/**
 * @param {number} freeMonths
 */
export function buildIntroCouponDescription(freeMonths) {
  const n = Math.max(1, Math.floor(freeMonths))
  return `신규 가입 후 쿠폰을 등록하면 ${n}개월 무료로 이용할 수 있습니다.`
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ couponCodeRaw?: string; now?: Date }} [opts]
 * @returns {Promise<null | { code: string; title: string; description: string; freeMonths: number }>}
 */
export async function resolveIntroductionPublicCoupon(executor, opts = {}) {
  const raw =
    opts.couponCodeRaw ??
    process.env.INTRO_PUBLIC_COUPON_CODE ??
    DEFAULT_INTRO_PUBLIC_COUPON_CODE
  const codeNormalized = normalizePromotionCode(raw)
  if (!codeNormalized) return null

  const promo = await findPromotionCodeByNormalized(executor, codeNormalized)
  if (!promo || !isIntroPublicFreeMonthsPromotion(promo)) {
    return null
  }

  const now = opts.now ?? new Date()
  const check = await validatePromotionCode(executor, promo.code, { now })
  if (!check.ok || !check.promo || !isIntroPublicFreeMonthsPromotion(check.promo)) {
    return null
  }

  const freeMonths = Math.floor(Number(check.promo.durationMonths))
  return {
    code: String(check.promo.code ?? codeNormalized),
    title: buildIntroCouponTitle(freeMonths),
    description: buildIntroCouponDescription(freeMonths),
    freeMonths,
  }
}