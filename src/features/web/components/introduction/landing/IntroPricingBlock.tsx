import { useState } from 'react'
import { copyTextToClipboard } from '../../../../../lib/clipboard'
import type { IntroductionPricingState } from '../../../hooks/useIntroductionPricing'
import {
  INTRO_COUPON,
  INTRO_PRICING,
} from '../../../config/introductionLandingContent'
import { IntroSectionHeading, IntroSectionLink, IntroSectionShell } from './introLandingPrimitives'

function formatWon(amount: number): string {
  return `${amount.toLocaleString('ko-KR')}원`
}

type IntroPricingBlockProps = {
  pricing: IntroductionPricingState
  goToSection: (id: string) => void
}

function PricingSkeleton() {
  return (
    <div className="intro-landing-pricing__cards" aria-hidden="true">
      <div className="intro-landing-pricing__card intro-landing-pricing__card--skeleton" />
      <div className="intro-landing-pricing__card intro-landing-pricing__card--skeleton" />
    </div>
  )
}

function PricingFallback({ goToSection }: { goToSection: (id: string) => void }) {
  return (
    <div className="intro-landing-pricing__fallback">
      <p>{INTRO_PRICING.fallbackMessage}</p>
      <IntroSectionLink
        sectionId="contact"
        className="intro-landing-btn intro-landing-btn--secondary intro-landing-btn--sm"
        onNavigate={goToSection}
      >
        {INTRO_PRICING.fallbackCta}
      </IntroSectionLink>
    </div>
  )
}

export function IntroPricingSection({ pricing, goToSection }: IntroPricingBlockProps) {
  const { status, monthly, annual } = pricing
  const showPlans = status === 'ready' && (monthly != null || annual != null)
  const showFallback = status === 'error' || (status === 'ready' && monthly == null && annual == null)

  const trialNote =
    status === 'ready' && pricing.coupon != null && pricing.coupon.freeMonths > 0
      ? `첫 시작은 ${pricing.coupon.freeMonths}개월 무료`
      : null

  return (
    <IntroSectionShell id="pricing" tone="light">
      <IntroSectionHeading
        sectionId="pricing"
        eyebrow={INTRO_PRICING.eyebrow}
        title={INTRO_PRICING.title}
        body={INTRO_PRICING.body}
      />

      {status === 'loading' ? (
        <div aria-busy="true" aria-label={INTRO_PRICING.loadingAria}>
          <PricingSkeleton />
        </div>
      ) : null}

      {showFallback ? <PricingFallback goToSection={goToSection} /> : null}

      {showPlans ? (
        <>
          {trialNote ? <p className="intro-landing-pricing__trial">{trialNote}</p> : null}
          <div className="intro-landing-pricing__cards">
            {monthly ? (
              <article className="intro-landing-pricing__card" aria-labelledby="intro-pricing-monthly-title">
                <h3 id="intro-pricing-monthly-title" className="intro-landing-pricing__card-label">
                  {INTRO_PRICING.monthlyCardLabel}
                </h3>
                <p className="intro-landing-pricing__plan-name">{monthly.name}</p>
                <p className="intro-landing-pricing__amount">{formatWon(monthly.totalAmount)}</p>
                <p className="intro-landing-pricing__vat">{INTRO_PRICING.vatNote}</p>
              </article>
            ) : null}
            {annual ? (
              <article className="intro-landing-pricing__card" aria-labelledby="intro-pricing-annual-title">
                <h3 id="intro-pricing-annual-title" className="intro-landing-pricing__card-label">
                  {INTRO_PRICING.annualCardLabel}
                </h3>
                {annual.bonusUsageMonths > 0 ? (
                  <p className="intro-landing-pricing__badge">
                    {annual.bonusUsageMonths}개월 추가 제공
                  </p>
                ) : null}
                <p className="intro-landing-pricing__plan-name">{annual.name}</p>
                <p className="intro-landing-pricing__amount">{formatWon(annual.totalAmount)}</p>
                <p className="intro-landing-pricing__detail">
                  {annual.baseUsageMonths}개월 결제 + {annual.bonusUsageMonths}개월 추가 · 총{' '}
                  {annual.totalUsageMonths}개월 이용
                </p>
                <p className="intro-landing-pricing__vat">{INTRO_PRICING.vatNote}</p>
              </article>
            ) : null}
          </div>
        </>
      ) : null}
    </IntroSectionShell>
  )
}

export function IntroCouponCard({
  coupon,
  codeTestId,
}: {
  coupon: NonNullable<IntroductionPricingState['coupon']>
  codeTestId: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(coupon.code)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div className="intro-landing-coupon">
      <p className="intro-landing-coupon__title">{coupon.title}</p>
      <div className="intro-landing-coupon__row">
        <code className="intro-landing-coupon__code" data-testid={codeTestId}>
          {coupon.code}
        </code>
        {/* eslint-disable-next-line no-restricted-syntax -- 소개 랜딩 전용 버튼 스타일(intro-landing-btn) */}
        <button
          type="button"
          className="intro-landing-btn intro-landing-btn--secondary intro-landing-btn--sm"
          onClick={() => void handleCopy()}
          aria-live="polite"
        >
          {copied ? INTRO_COUPON.copiedFeedback : INTRO_COUPON.copyButton}
        </button>
      </div>
      <p className="intro-landing-coupon__hint">{INTRO_COUPON.registerHint}</p>
    </div>
  )
}

export function IntroCouponSection({ pricing }: Pick<IntroPricingBlockProps, 'pricing'>) {
  const coupon = pricing.status === 'ready' ? pricing.coupon : null

  if (!coupon) {
    return null
  }

  return (
    <IntroSectionShell id="coupon" tone="soft">
      <IntroSectionHeading
        sectionId="coupon"
        eyebrow={INTRO_COUPON.eyebrow}
        title={INTRO_COUPON.title}
        body={coupon.description}
      />
      <IntroCouponCard coupon={coupon} codeTestId="intro-signup-coupon-code" />
    </IntroSectionShell>
  )
}
