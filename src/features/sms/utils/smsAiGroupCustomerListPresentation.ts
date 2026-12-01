import type { SmsBulkSearchCustomer } from '../types/smsBulkRecipient.types'

/** SMS·알림 D-day 규칙과 동일: 미래 D-n, 당일 오늘, 과거 D+n (이중 마이너스 방지). */
export function formatSmsSangnyeongDdayDisplay(dday: number | null | undefined): string {
  if (dday == null || !Number.isFinite(dday)) {
    return '-'
  }
  if (dday === 0) {
    return '오늘'
  }
  if (dday > 0) {
    return `D-${dday}`
  }
  return `D+${Math.abs(dday)}`
}

export function inferAiSmsGroupAgeColumnLabel(appliedConditions: string[]): '보험나이' | '만나이' {
  const joined = appliedConditions.join(' ')
  if (/만\s*나이|만나이/.test(joined)) {
    return '만나이'
  }
  return '보험나이'
}

const RESTRICTION_LABELS: Record<string, string> = {
  no_phone: '연락처 없음',
  opt_out: '수신거부',
  invalid_phone: '발송 제한',
}

export function formatSmsAiGroupRestrictionBadge(blockedReason: string | null | undefined): string | null {
  if (!blockedReason) {
    return null
  }
  return RESTRICTION_LABELS[blockedReason] ?? '발송 제한'
}

export type AiSmsGroupListSelectionSummary = {
  displayedCount: number
  selectedCount: number
  selectedSendableCount: number
  selectedRestrictedCount: number
  displayedSendableCount: number
  displayedRestrictedCount: number
  allDisplayedSelected: boolean
  noneDisplayedSelected: boolean
  someDisplayedSelected: boolean
}

export function summarizeAiSmsGroupListSelection(
  customers: SmsBulkSearchCustomer[],
  excludedIds: Set<number>,
): AiSmsGroupListSelectionSummary {
  const displayedCount = customers.length
  let selectedCount = 0
  let selectedSendableCount = 0
  let selectedRestrictedCount = 0
  let displayedSendableCount = 0
  let displayedRestrictedCount = 0

  for (const row of customers) {
    if (row.canSend) {
      displayedSendableCount += 1
    } else {
      displayedRestrictedCount += 1
    }
    if (excludedIds.has(row.customerId)) {
      continue
    }
    selectedCount += 1
    if (row.canSend) {
      selectedSendableCount += 1
    } else {
      selectedRestrictedCount += 1
    }
  }

  return {
    displayedCount,
    selectedCount,
    selectedSendableCount,
    selectedRestrictedCount,
    displayedSendableCount,
    displayedRestrictedCount,
    allDisplayedSelected: displayedCount > 0 && selectedCount === displayedCount,
    noneDisplayedSelected: selectedCount === 0,
    someDisplayedSelected: selectedCount > 0 && selectedCount < displayedCount,
  }
}