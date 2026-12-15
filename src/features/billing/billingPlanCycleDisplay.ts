/** 요금제 주기·이용 개월 표시 — 관리자·결제 화면 공용 */

export type PlanCycleKind = 'monthly' | 'yearly'

/** 체크아웃 planChoices.yearly 등 — 이용 개월 라벨 판별에 필요한 최소 필드 */
export type YearlyUsageLabelSource = {
  baseUsageMonths?: number
  bonusUsageMonths?: number
  legacyDerived?: boolean
  independentYearly?: boolean
}

/**
 * 독립 연간 요금제일 때만 이용기간 문구 반환. 레거시(월×10 파생)는 null.
 */
export function formatIndependentYearlyUsageLabel(
  offer: YearlyUsageLabelSource | null | undefined,
): string | null {
  if (!offer || offer.legacyDerived) {
    return null
  }
  const hasMonthFields =
    offer.baseUsageMonths != null && offer.bonusUsageMonths != null
  const isIndependent = offer.independentYearly === true || hasMonthFields
  if (!isIndependent) {
    return null
  }
  return formatUsageMonthsSummary(
    offer.baseUsageMonths ?? 1,
    offer.bonusUsageMonths ?? 0,
  )
}

export function formatUsageMonthsSummary(base: number, bonus: number): string {
  const baseMonths = Math.max(1, Math.floor(base) || 1)
  const bonusMonths = Math.max(0, Math.floor(bonus) || 0)
  const total = baseMonths + bonusMonths
  if (bonusMonths > 0) {
    return `${baseMonths}개월 + ${bonusMonths}개월 무료 (총 ${total}개월)`
  }
  return `${total}개월 이용`
}

export function formatMonthlyEquivalent(totalAmount: number, usageMonths: number): string {
  const months = Math.max(1, Math.floor(usageMonths) || 1)
  const perMonth = Math.round(Math.max(0, totalAmount) / months)
  return perMonth.toLocaleString('ko-KR')
}

export function planCycleLabel(cycle: string | null | undefined): string {
  return String(cycle ?? 'monthly').toLowerCase() === 'yearly' ? '연간' : '월간'
}