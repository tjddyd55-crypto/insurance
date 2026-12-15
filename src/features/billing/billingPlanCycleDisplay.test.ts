import { describe, expect, it } from 'vitest'
import { formatMonthlyEquivalent, formatUsageMonthsSummary } from './billingPlanCycleDisplay'

describe('billingPlanCycleDisplay', () => {
  it('연간 이용 개월 요약', () => {
    expect(formatUsageMonthsSummary(12, 2)).toBe('12개월 + 2개월 무료 (총 14개월)')
  })

  it('월 환산', () => {
    expect(formatMonthlyEquivalent(178800, 14)).toBe('12,771')
  })
})