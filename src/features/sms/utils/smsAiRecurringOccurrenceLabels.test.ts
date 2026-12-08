import { describe, expect, it } from 'vitest'
import {
  formatAiRecurringExcludedReasonCode,
  formatAiRecurringExcludedReasonsSummary,
  formatAiRecurringFailureReason,
  formatAiRecurringReviewReason,
} from './smsAiRecurringOccurrenceLabels'

describe('formatAiRecurringExcludedReasonCode', () => {
  it('maps opt-out codes via AI group restriction labels', () => {
    expect(formatAiRecurringExcludedReasonCode('opt_out')).toBe('수신거부')
    expect(formatAiRecurringExcludedReasonCode('customer_sms_opt_out')).toBe('고객 수신거부')
  })

  it('maps phone and restriction codes', () => {
    expect(formatAiRecurringExcludedReasonCode('no_phone')).toBe('휴대폰 번호 없음')
    expect(formatAiRecurringExcludedReasonCode('missing_phone')).toBe('휴대폰 번호 없음')
    expect(formatAiRecurringExcludedReasonCode('invalid_phone')).toBe('휴대폰 번호 오류')
    expect(formatAiRecurringExcludedReasonCode('deleted')).toBe('삭제된 고객')
    expect(formatAiRecurringExcludedReasonCode('duplicate')).toBe('중복')
    expect(formatAiRecurringExcludedReasonCode('restricted')).toBe('발송 제한')
  })

  it('maps medical-related codes and keeps unknown', () => {
    expect(formatAiRecurringExcludedReasonCode('customer_medical_filter')).toBe('의료정보 필터')
    expect(formatAiRecurringExcludedReasonCode('custom_policy')).toBe('custom_policy')
  })
})

describe('formatAiRecurringExcludedReasonsSummary', () => {
  it('joins labeled counts', () => {
    expect(
      formatAiRecurringExcludedReasonsSummary({ opt_out: 1, customer_sms_opt_out: 1 }),
    ).toBe('수신거부 1, 고객 수신거부 1')
  })

  it('returns null when empty', () => {
    expect(formatAiRecurringExcludedReasonsSummary(null)).toBeNull()
    expect(formatAiRecurringExcludedReasonsSummary({})).toBeNull()
  })
})

describe('formatAiRecurringFailureReason', () => {
  it('maps known failure codes', () => {
    expect(formatAiRecurringFailureReason('no_sendable_targets')).toBe('발송 가능 대상 없음')
    expect(formatAiRecurringFailureReason('no_reference_material')).toBe('참고자료 없음')
    expect(formatAiRecurringFailureReason('inactive')).toBe('비활성 규칙')
  })

  it('passes through unknown codes', () => {
    expect(formatAiRecurringFailureReason('upstream_error')).toBe('upstream_error')
  })
})

describe('formatAiRecurringReviewReason', () => {
  it('maps review codes to Korean', () => {
    expect(formatAiRecurringReviewReason('specific_insurer_product')).toBe(
      '특정 보험사·상품 언급(확인 필요)',
    )
    expect(formatAiRecurringReviewReason('promotional')).toBe('광고성 문구(확인 필요)')
  })

  it('passes through unknown codes', () => {
    expect(formatAiRecurringReviewReason('other_flag')).toBe('other_flag')
  })
})