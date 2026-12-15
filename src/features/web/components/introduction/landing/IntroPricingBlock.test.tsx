import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { IntroductionPricingState } from '../../../hooks/useIntroductionPricing'
import { IntroCouponSection, IntroPricingSection } from './IntroPricingBlock'

function renderPricing(pricing: IntroductionPricingState) {
  return renderToStaticMarkup(
    <IntroPricingSection pricing={pricing} goToSection={() => {}} />,
  ).replace(/\s+/g, ' ')
}

function renderCoupon(pricing: IntroductionPricingState) {
  return renderToStaticMarkup(<IntroCouponSection pricing={pricing} />)
}

const readyWithPlans: IntroductionPricingState = {
  status: 'ready',
  monthly: {
    code: 'insurance_basic',
    name: '월간 이용권',
    totalAmount: 14900,
    usageMonths: 1,
  },
  annual: {
    code: 'insurance_annual',
    name: '연간 이용권',
    totalAmount: 178800,
    baseUsageMonths: 12,
    bonusUsageMonths: 2,
    totalUsageMonths: 14,
  },
  coupon: {
    code: 'WELCOME1M',
    title: '신규 가입 혜택',
    description: '첫 달 이용 요금 면제 쿠폰',
    freeMonths: 1,
  },
}

describe('IntroPricingSection', () => {
  it('renders monthly and annual amounts from API data', () => {
    const html = renderPricing(readyWithPlans)
    expect(html).toContain('14,900원')
    expect(html).toContain('178,800원')
    expect(html).toContain('12개월 결제 + 2개월 추가 · 총 14개월 이용')
    expect(html).toContain('부가세 포함')
  })

  it('shows fallback when request failed', () => {
    const html = renderPricing({ status: 'error', monthly: null, annual: null, coupon: null })
    expect(html).toContain('요금 정보는 문의해 주세요')
  })

  it('shows fallback when both plans are null', () => {
    const html = renderPricing({ status: 'ready', monthly: null, annual: null, coupon: null })
    expect(html).toContain('요금 정보는 문의해 주세요')
  })
})

describe('IntroCouponSection', () => {
  it('is hidden when coupon is null', () => {
    const html = renderCoupon({ status: 'ready', monthly: null, annual: null, coupon: null })
    expect(html).toBe('')
  })

  it('renders coupon code and copy button', () => {
    const html = renderCoupon(readyWithPlans)
    expect(html).toContain('WELCOME1M')
    expect(html).toContain('코드 복사')
    expect(html).toContain('ONE FC 설치 후 회원가입하고 쿠폰을 등록하세요.')
  })
})