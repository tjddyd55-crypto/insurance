import { describe, expect, it } from 'vitest'
import { isApplyPromotionTrialingSuccess } from './billingApplyPromotion'

describe('isApplyPromotionTrialingSuccess', () => {
  it('accepts trialing extension success', () => {
    expect(
      isApplyPromotionTrialingSuccess({
        ok: true,
        status: 'trialing',
        trialEndsAt: '2027-03-20',
      }),
    ).toBe(true)
  })

  it('does not accept active_paid as a trial coupon response', () => {
    expect(
      isApplyPromotionTrialingSuccess({
        success: true,
        subscription: {
          status: 'active_paid',
          trialEndsAt: '2027-01-21',
        },
      }),
    ).toBe(false)
  })

  it('rejects missing entitlement end', () => {
    expect(
      isApplyPromotionTrialingSuccess({
        ok: true,
        status: 'trialing',
      }),
    ).toBe(false)
  })
})
