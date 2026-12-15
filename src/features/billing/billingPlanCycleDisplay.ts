/** 요금제 주기·이용 개월 표시 — 관리자·결제 화면 공용 */

export type PlanCycleKind = 'monthly' | 'yearly'

/** 체크아웃 planChoices.yearly 등 — 이용 개월 라벨 판별에 필요한 최소 필드 */
export type YearlyUsageLabelSource = {
  planCode?: string
  label?: string
  baseUsageMonths?: number
  bonusUsageMonths?: number
  legacyDerived?: boolean
  independentYearly?: boolean
}

/** 독립 연간 요금제(planChoices.yearly · cycle=yearly) 여부. 레거시 월×10 파생은 false. */
export function isIndependentYearlyPlanOffer(
  offer: YearlyUsageLabelSource | null | undefined,
): boolean {
  if (!offer || offer.legacyDerived) {
    return false
  }
  if (offer.independentYearly === true) {
    return true
  }
  return offer.baseUsageMonths != null && offer.bonusUsageMonths != null
}

/** VAT 포함 금액 + 주기 단위 표기 (관리자·GA 지정 등). */
export function formatDisplayPriceWithVatNote(
  totalAmount: number,
  cycle: string | null | undefined,
  opts?: { applyVat?: boolean },
): string {
  const displayPrice = `${Math.max(0, Math.round(totalAmount)).toLocaleString('ko-KR')}원`
  const unit = String(cycle ?? 'monthly').toLowerCase() === 'yearly' ? '연' : '월'
  const vatNote = opts?.applyVat === false ? 'VAT 미적용' : 'VAT 포함'
  return `${displayPrice} / ${unit} (${vatNote})`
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
  if (!isIndependentYearlyPlanOffer(offer)) {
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