import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CheckoutPlanSection } from './BillingCheckoutSections'
import type { BillingCheckoutViewProps } from './billingCheckoutViewProps'

function baseProps(): BillingCheckoutViewProps {
  return {
    loading: false,
    summaryLoadError: null,
    error: '',
    summary: {
      subscriptionStatus: 'pending_payment',
      billingCycle: 'monthly',
      trialEndsAt: null,
      plan: {
        code: 'insurance_basic',
        name: '기본',
        monthlyPrice: 13545,
        monthlyVat: 1355,
        monthlyTotal: 14900,
        yearlyPrice: 162545,
        yearlyVat: 16255,
        yearlyTotal: 178800,
        currency: 'KRW',
      },
      planChoices: {
        monthly: {
          planCode: 'insurance_basic',
          chargePlanCode: 'insurance_basic',
          label: '월간 CRM',
          totalAmount: 14900,
          cycle: 'monthly',
          billingCycle: 'monthly',
          baseUsageMonths: 1,
          bonusUsageMonths: 0,
          totalUsageMonths: 1,
        },
        yearly: {
          planCode: 'insurance_annual',
          chargePlanCode: 'insurance_annual',
          label: '연간 CRM',
          totalAmount: 178800,
          cycle: 'yearly',
          billingCycle: 'yearly',
          baseUsageMonths: 12,
          bonusUsageMonths: 2,
          totalUsageMonths: 14,
          independentYearly: true,
        },
      },
      referral: null,
    },
    checkoutMode: 'pending_payment',
    billingCycle: 'yearly',
    onSelectCycle: () => {},
    promoAllowed: true,
    promoCode: '',
    onPromoCodeChange: () => {},
    onApplyPromo: () => {},
    onClearPromo: () => {},
    promoMessage: '',
    quote: null,
    quoteLoading: false,
    checkoutConfig: null,
    hasBillingKey: false,
    canUseToss: false,
    isActiveEntitled: false,
    submitting: false,
    ctaLabel: '결제',
    ctaDisabled: true,
    onRegisterCard: () => {},
    onPrimaryAction: () => {},
    onGoManage: () => {},
    onGoCrm: () => {},
    canRunTestCharge: false,
    qaTestCode: '',
    onQaTestCodeChange: () => {},
    onTestCharge: () => {},
    variant: 'pc',
  }
}

describe('CheckoutPlanSection', () => {
  it('월간·연간 금액과 14개월 이용 문구를 표시한다', () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutPlanSection, { props: baseProps() }),
    )
    expect(html).toContain('14,900')
    expect(html).toContain('178,800')
    expect(html).toContain('14개월')
    expect(html).toContain('data-testid="checkout-plan-yearly"')
  })
})