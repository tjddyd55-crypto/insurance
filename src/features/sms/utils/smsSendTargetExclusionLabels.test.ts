import { describe, expect, it } from 'vitest'
import {
  formatSmsSendExclusionReasonCode,
  formatSmsSendExclusionReasonsSummary,
} from './smsSendTargetExclusionLabels'

describe('formatSmsSendExclusionReasonCode', () => {
  it('maps known exclusion codes to Korean labels', () => {
    expect(formatSmsSendExclusionReasonCode('opt_out')).toBe('수신거부')
    expect(formatSmsSendExclusionReasonCode('customer_sms_opt_out')).toBe('고객 수신거부')
    expect(formatSmsSendExclusionReasonCode('invalid_phone')).toBe('발송 제한')
  })
})

describe('formatSmsSendExclusionReasonsSummary', () => {
  it('builds comma-separated summary from counts', () => {
    expect(
      formatSmsSendExclusionReasonsSummary({
        opt_out: 2,
        customer_sms_opt_out: 1,
        invalid_phone: 1,
      }),
    ).toBe('수신거부 2, 고객 수신거부 1, 발송 제한 1')
  })
})