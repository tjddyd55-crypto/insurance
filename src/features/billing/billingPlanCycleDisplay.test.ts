import { describe, expect, it } from 'vitest'
import {
  formatDisplayPriceWithVatNote,
  formatIndependentYearlyUsageLabel,
  formatMonthlyEquivalent,
  formatUsageMonthsSummary,
  isIndependentYearlyPlanOffer,
} from './billingPlanCycleDisplay'

describe('billingPlanCycleDisplay', () => {
  it('연간 이용 개월 요약', () => {
    expect(formatUsageMonthsSummary(12, 2)).toBe('12개월 + 2개월 무료 (총 14개월)')
  })

  it('월 환산', () => {
    expect(formatMonthlyEquivalent(178800, 14)).toBe('12,771')
  })

  it('독립 연간: 12+2 이용기간 문구', () => {
    expect(
      formatIndependentYearlyUsageLabel({
        independentYearly: true,
        baseUsageMonths: 12,
        bonusUsageMonths: 2,
      }),
    ).toBe('12개월 + 2개월 무료 (총 14개월)')
  })

  it('레거시 연간(월×10): 이용기간 문구 없음', () => {
    expect(
      formatIndependentYearlyUsageLabel({
        legacyDerived: true,
        baseUsageMonths: 1,
        bonusUsageMonths: 0,
        independentYearly: false,
      }),
    ).toBeNull()
  })

  it('연간 요금제 가격 표기는 / 연', () => {
    expect(formatDisplayPriceWithVatNote(178800, 'yearly')).toBe('178,800원 / 연 (VAT 포함)')
    expect(formatDisplayPriceWithVatNote(8800, 'monthly')).toBe('8,800원 / 월 (VAT 포함)')
  })

  it('독립 연간 offer 판별', () => {
    expect(isIndependentYearlyPlanOffer({ independentYearly: true })).toBe(true)
    expect(isIndependentYearlyPlanOffer({ legacyDerived: true })).toBe(false)
  })

  it('무료 개월 0: 기본 개월만 표시', () => {
    expect(
      formatIndependentYearlyUsageLabel({
        independentYearly: true,
        baseUsageMonths: 12,
        bonusUsageMonths: 0,
      }),
    ).toBe('12개월 이용')
  })
})