import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CheckoutPlanSection, CheckoutSummaryPanel } from './BillingCheckoutSections'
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
  it('월간·연간 금액과 12+2 이용기간 문구를 표시한다', () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutPlanSection, { props: baseProps() }),
    )
    expect(html).toContain('14,900')
    expect(html).toContain('178,800')
    expect(html).toContain('12개월 + 2개월 무료 (총 14개월)')
    expect(html).toContain('data-testid="checkout-plan-yearly"')
  })

  it('레거시 연간 선택지에는 무료 개월 문구를 붙이지 않는다', () => {
    const props = baseProps()
    props.summary = {
      ...props.summary!,
      planChoices: {
        ...props.summary!.planChoices!,
        yearly: {
          planCode: 'insurance_basic',
          label: '레거시 연간',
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
    }
    const html = renderToStaticMarkup(createElement(CheckoutPlanSection, { props }))
    expect(html).not.toContain('무료')
    expect(html).not.toContain('12개월 +')
  })
})

describe('CheckoutSummaryPanel', () => {
  it('연간 결제 요약에 이용기간 행을 표시한다', () => {
    const props = baseProps()
    props.billingCycle = 'yearly'
    const html = renderToStaticMarkup(createElement(CheckoutSummaryPanel, { props }))
    expect(html).toContain('data-testid="checkout-summary-yearly-usage"')
    expect(html).toContain('12개월 + 2개월 무료 (총 14개월)')
  })
})