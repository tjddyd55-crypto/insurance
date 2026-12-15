import { describe, expect, it } from 'vitest'
import { resolveBillingCycleChangeYearlyUsageLine, resolvePlanDisplayName } from './billingManageViewUtils'
import type { CheckoutSummary } from './api/insuranceBillingApi'
import type { BillingManageSubscription } from './billingManageViewUtils'

function summaryWithYearly(
  yearly: NonNullable<CheckoutSummary['planChoices']>['yearly'],
): CheckoutSummary {
  return {
    subscriptionStatus: 'active_paid',
    billingCycle: 'monthly',
    trialEndsAt: null,
    referral: null,
    plan: null,
    planChoices: { monthly: yearly, yearly },
  }
}

describe('resolveBillingCycleChangeYearlyUsageLine', () => {
  it('연간 변경 확인창에 12+2 이용기간 문구', () => {
    const line = resolveBillingCycleChangeYearlyUsageLine(
      'yearly',
      summaryWithYearly({
        planCode: 'insurance_annual',
        label: '연간',
        totalAmount: 178800,
        cycle: 'yearly',
        billingCycle: 'yearly',
        baseUsageMonths: 12,
        bonusUsageMonths: 2,
        totalUsageMonths: 14,
        independentYearly: true,
      }),
    )
    expect(line).toBe('12개월 + 2개월 무료 (총 14개월)')
  })

  it('월간 변경 시 이용기간 문구 없음', () => {
    const line = resolveBillingCycleChangeYearlyUsageLine('monthly', null)
    expect(line).toBeNull()
  })

  it('레거시 연간은 문구 없음', () => {
    const line = resolveBillingCycleChangeYearlyUsageLine(
      'yearly',
      summaryWithYearly({
        planCode: 'insurance_basic',
        label: '기본',
        totalAmount: 88000,
        cycle: 'monthly',
        billingCycle: 'yearly',
        baseUsageMonths: 1,
        bonusUsageMonths: 0,
        totalUsageMonths: 12,
        legacyDerived: true,
        independentYearly: false,
      }),
    )
    expect(line).toBeNull()
  })
})

function manageSummary(overrides: Partial<CheckoutSummary> = {}): CheckoutSummary {
  return {
    subscriptionStatus: 'active_paid',
    billingCycle: 'yearly',
    trialEndsAt: null,
    referral: null,
    plan: {
      code: 'insurance_basic',
      name: '보험 CRM 기본 요금제',
      monthlyPrice: 8000,
      monthlyVat: 800,
      monthlyTotal: 8800,
      yearlyPrice: 80000,
      yearlyVat: 8000,
      yearlyTotal: 88000,
      currency: 'KRW',
    },
    planName: '보험 CRM 기본 요금제',
    accessPlan: 'insurance_basic',
    planChoices: {
      monthly: {
        planCode: 'insurance_basic',
        label: '보험 CRM 기본 요금제',
        totalAmount: 8800,
        cycle: 'monthly',
        billingCycle: 'monthly',
        baseUsageMonths: 1,
        bonusUsageMonths: 0,
        totalUsageMonths: 1,
      },
      yearly: {
        planCode: 'insurance_annual',
        label: '보험 CRM 연간 요금제',
        totalAmount: 178800,
        cycle: 'yearly',
        billingCycle: 'yearly',
        baseUsageMonths: 12,
        bonusUsageMonths: 2,
        totalUsageMonths: 14,
        independentYearly: true,
      },
    },
    ...overrides,
  }
}

describe('resolvePlanDisplayName', () => {
  it('독립 연간 구독: summary.planName(월간) 대신 연간 요금제명', () => {
    const sub: BillingManageSubscription = {
      status: 'active_paid',
      planCode: 'insurance_annual',
      planName: '보험 CRM 기본 요금제',
      billingCycle: 'yearly',
      currentPeriodStart: null,
      currentPeriodEnd: null,
      nextBillingAt: null,
    }
    expect(resolvePlanDisplayName(sub, manageSummary())).toBe('보험 CRM 연간 요금제')
  })

  it('월간 구독: 기존 planName 유지', () => {
    const sub: BillingManageSubscription = {
      status: 'active_paid',
      planCode: 'insurance_basic',
      planName: '보험 CRM 기본 요금제',
      billingCycle: 'monthly',
      currentPeriodStart: null,
      currentPeriodEnd: null,
      nextBillingAt: null,
    }
    expect(resolvePlanDisplayName(sub, manageSummary({ billingCycle: 'monthly' }))).toBe(
      '보험 CRM 기본 요금제',
    )
  })

  it('레거시 연간(월간 요금제 행): 월간 요금제명 유지', () => {
    const summary = manageSummary({
      planChoices: {
        monthly: manageSummary().planChoices!.monthly,
        yearly: {
          planCode: 'insurance_basic',
          label: '보험 CRM 기본 요금제',
          totalAmount: 88000,
          cycle: 'monthly',
          billingCycle: 'yearly',
          baseUsageMonths: 1,
          bonusUsageMonths: 0,
          totalUsageMonths: 12,
          legacyDerived: true,
          independentYearly: false,
        },
      },
    })
    const sub: BillingManageSubscription = {
      status: 'active_paid',
      planCode: 'insurance_basic',
      planName: '보험 CRM 기본 요금제',
      billingCycle: 'yearly',
      currentPeriodStart: null,
      currentPeriodEnd: null,
      nextBillingAt: null,
    }
    expect(resolvePlanDisplayName(sub, summary)).toBe('보험 CRM 기본 요금제')
  })
})