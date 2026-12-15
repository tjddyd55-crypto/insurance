import { resolveApiUrl } from '../../../lib/apiClient'

export type IntroductionPricingPlanMonthly = {
  code: string
  name: string
  totalAmount: number
  usageMonths: number
}

export type IntroductionPricingPlanAnnual = {
  code: string
  name: string
  totalAmount: number
  baseUsageMonths: number
  bonusUsageMonths: number
  totalUsageMonths: number
}

export type IntroductionPricingCoupon = {
  code: string
  title: string
  description: string
  freeMonths: number
}

export type IntroductionPricingResponse = {
  ok: true
  plans: {
    monthly: IntroductionPricingPlanMonthly | null
    annual: IntroductionPricingPlanAnnual | null
  }
  coupon: IntroductionPricingCoupon | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseMonthlyPlan(value: unknown): IntroductionPricingPlanMonthly | null {
  if (!isRecord(value)) return null
  const { code, name, totalAmount, usageMonths } = value
  if (typeof code !== 'string' || typeof name !== 'string') return null
  if (typeof totalAmount !== 'number' || !Number.isFinite(totalAmount)) return null
  if (typeof usageMonths !== 'number' || !Number.isFinite(usageMonths)) return null
  return { code, name, totalAmount, usageMonths }
}

function parseAnnualPlan(value: unknown): IntroductionPricingPlanAnnual | null {
  if (!isRecord(value)) return null
  const { code, name, totalAmount, baseUsageMonths, bonusUsageMonths, totalUsageMonths } = value
  if (typeof code !== 'string' || typeof name !== 'string') return null
  if (typeof totalAmount !== 'number' || !Number.isFinite(totalAmount)) return null
  if (typeof baseUsageMonths !== 'number' || !Number.isFinite(baseUsageMonths)) return null
  if (typeof bonusUsageMonths !== 'number' || !Number.isFinite(bonusUsageMonths)) return null
  if (typeof totalUsageMonths !== 'number' || !Number.isFinite(totalUsageMonths)) return null
  return { code, name, totalAmount, baseUsageMonths, bonusUsageMonths, totalUsageMonths }
}

function parseCoupon(value: unknown): IntroductionPricingCoupon | null {
  if (!isRecord(value)) return null
  const { code, title, description, freeMonths } = value
  if (typeof code !== 'string' || typeof title !== 'string' || typeof description !== 'string') {
    return null
  }
  if (typeof freeMonths !== 'number' || !Number.isFinite(freeMonths)) return null
  return { code, title, description, freeMonths }
}

/**
 * 소개 랜딩 이용요금 (인증 불필요, Cache-Control: no-store).
 * 실패 시 throw — 호출부에서 폴백 UI 처리.
 */
export async function fetchIntroductionPricing(
  signal?: AbortSignal,
): Promise<IntroductionPricingResponse> {
  const response = await fetch(resolveApiUrl('/api/public/introduction/pricing'), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })

  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error('introduction pricing request failed')
  }

  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('introduction pricing invalid payload')
  }

  const plansRaw = payload.plans
  if (!isRecord(plansRaw)) {
    throw new Error('introduction pricing missing plans')
  }

  return {
    ok: true,
    plans: {
      monthly: parseMonthlyPlan(plansRaw.monthly),
      annual: parseAnnualPlan(plansRaw.annual),
    },
    coupon: parseCoupon(payload.coupon),
  }
}