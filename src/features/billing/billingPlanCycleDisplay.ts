/** 요금제 주기·이용 개월 표시 — 관리자·결제 화면 공용 */

export type PlanCycleKind = 'monthly' | 'yearly'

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