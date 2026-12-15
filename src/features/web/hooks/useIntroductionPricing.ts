import { useEffect, useState } from 'react'
import {
  fetchIntroductionPricing,
  type IntroductionPricingCoupon,
  type IntroductionPricingPlanAnnual,
  type IntroductionPricingPlanMonthly,
} from '../api/publicIntroductionPricingApi'

export type IntroductionPricingStatus = 'loading' | 'ready' | 'error'

export type IntroductionPricingState = {
  status: IntroductionPricingStatus
  monthly: IntroductionPricingPlanMonthly | null
  annual: IntroductionPricingPlanAnnual | null
  coupon: IntroductionPricingCoupon | null
}

export const INTRODUCTION_PRICING_INITIAL: IntroductionPricingState = {
  status: 'loading',
  monthly: null,
  annual: null,
  coupon: null,
}

const INITIAL = INTRODUCTION_PRICING_INITIAL

export function useIntroductionPricing(): IntroductionPricingState {
  const [state, setState] = useState<IntroductionPricingState>(INITIAL)

  useEffect(() => {
    const controller = new AbortController()

    void fetchIntroductionPricing(controller.signal)
      .then((data) => {
        setState({
          status: 'ready',
          monthly: data.plans.monthly,
          annual: data.plans.annual,
          coupon: data.coupon,
        })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setState({
          status: 'error',
          monthly: null,
          annual: null,
          coupon: null,
        })
      })

    return () => controller.abort()
  }, [])

  return state
}