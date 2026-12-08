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
  customer_sms_opt_out: '고객 수신거부',
  invalid_phone: '발송 제한',
}

export function formatSmsAiGroupRestrictionBadge(blockedReason: string | null | undefined): string | null {
  if (!blockedReason) {
    return null
  }
  return RESTRICTION_LABELS[blockedReason] ?? '발송 제한'
}

/** 목록 화면 페이지 크기. 선택·집계는 이 크기와 무관하게 발송 가능 고객 전체를 쓴다. */
export const SMS_AI_GROUP_LIST_PAGE_SIZE = 50

export type AiSmsGroupCustomerSplit = {
  sendable: SmsBulkSearchCustomer[]
  restricted: SmsBulkSearchCustomer[]
}

export function partitionAiSmsGroupCustomers(customers: SmsBulkSearchCustomer[]): AiSmsGroupCustomerSplit {
  const seen = new Set<number>()
  const sendable: SmsBulkSearchCustomer[] = []
  const restricted: SmsBulkSearchCustomer[] = []
  for (const row of customers) {
    if (!Number.isInteger(row.customerId) || row.customerId <= 0 || seen.has(row.customerId)) {
      continue
    }
    seen.add(row.customerId)
    if (row.canSend) {
      sendable.push(row)
    } else {
      restricted.push(row)
    }
  }
  return { sendable, restricted }
}

export function selectedSendableCustomerIds(
  sendableCustomers: SmsBulkSearchCustomer[],
  excludedIds: Set<number>,
): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  for (const row of sendableCustomers) {
    if (!row.canSend || seen.has(row.customerId) || excludedIds.has(row.customerId)) {
      continue
    }
    seen.add(row.customerId)
    ids.push(row.customerId)
  }
  return ids
}

export function canCreateAiSmsGroup(selectedCount: number, previewToken: string | null | undefined): boolean {
  return selectedCount > 0 && Boolean(previewToken)
}

export function pageSlice<T>(items: T[], pageIndex: number, pageSize: number): {
  pageItems: T[]
  pageIndex: number
  pageCount: number
} {
  const size = Math.max(1, pageSize)
  const pageCount = Math.max(1, Math.ceil(items.length / size))
  const safeIndex = Math.min(Math.max(pageIndex, 0), pageCount - 1)
  const start = safeIndex * size
  return {
    pageItems: items.slice(start, start + size),
    pageIndex: safeIndex,
    pageCount,
  }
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
  const { sendable, restricted } = partitionAiSmsGroupCustomers(customers)
  const selectedIds = selectedSendableCustomerIds(sendable, excludedIds)
  const selectedCount = selectedIds.length
  const displayedSendableCount = sendable.length
  const displayedRestrictedCount = restricted.length

  return {
    displayedCount: displayedSendableCount + displayedRestrictedCount,
    selectedCount,
    selectedSendableCount: selectedCount,
    selectedRestrictedCount: 0,
    displayedSendableCount,
    displayedRestrictedCount,
    allDisplayedSelected: displayedSendableCount > 0 && selectedCount === displayedSendableCount,
    noneDisplayedSelected: selectedCount === 0,
    someDisplayedSelected: selectedCount > 0 && selectedCount < displayedSendableCount,
  }
}