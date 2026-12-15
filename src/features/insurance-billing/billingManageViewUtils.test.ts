import { describe, expect, it } from 'vitest'
import { resolveBillingCycleChangeYearlyUsageLine } from './billingManageViewUtils'
import type { CheckoutSummary } from './api/insuranceBillingApi'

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