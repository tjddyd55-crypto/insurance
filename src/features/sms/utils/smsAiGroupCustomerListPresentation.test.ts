import { describe, expect, it } from 'vitest'

import {
  canCreateAiSmsGroup,
  formatSmsAiGroupRestrictionBadge,
  formatSmsSangnyeongDdayDisplay,
  inferAiSmsGroupAgeColumnLabel,
  pageSlice,
  partitionAiSmsGroupCustomers,
  selectedSendableCustomerIds,
  SMS_AI_GROUP_LIST_PAGE_SIZE,
  summarizeAiSmsGroupListSelection,
} from './smsAiGroupCustomerListPresentation'
import type { SmsBulkSearchCustomer } from '../types/smsBulkRecipient.types'

function row(overrides: Partial<SmsBulkSearchCustomer> & { customerId: number }): SmsBulkSearchCustomer {
  return {
    name: '테스트',
    gender: 'male',
    genderLabel: '남',
    birthDate: null,
    phone: '01012345678',
    phoneDisplay: '010-1234-5678',
    insuranceAge: 40,
    sangnyeongDday: 3,
    sangnyeongLabel: '상령일 D-3',
    canSend: true,
    blockedReason: null,
    ...overrides,
  }
}

describe('formatSmsSangnyeongDdayDisplay', () => {
  it('avoids double minus for negative offsets', () => {
    expect(formatSmsSangnyeongDdayDisplay(-16)).toBe('D+16')
    expect(formatSmsSangnyeongDdayDisplay(16)).toBe('D-16')
    expect(formatSmsSangnyeongDdayDisplay(0)).toBe('오늘')
    expect(formatSmsSangnyeongDdayDisplay(null)).toBe('-')
  })
})

describe('inferAiSmsGroupAgeColumnLabel', () => {
  it('detects 만나이 from applied condition lines', () => {
    expect(inferAiSmsGroupAgeColumnLabel(['만나이 50세 이상'])).toBe('만나이')
    expect(inferAiSmsGroupAgeColumnLabel(['보험나이 50세 이상'])).toBe('보험나이')
  })
})

describe('formatSmsAiGroupRestrictionBadge', () => {
  it('maps eligibility codes to short badges', () => {
    expect(formatSmsAiGroupRestrictionBadge(null)).toBe(null)
    expect(formatSmsAiGroupRestrictionBadge('no_phone')).toBe('연락처 없음')
    expect(formatSmsAiGroupRestrictionBadge('opt_out')).toBe('수신거부')
    expect(formatSmsAiGroupRestrictionBadge('customer_sms_opt_out')).toBe('고객 수신거부')
    expect(formatSmsAiGroupRestrictionBadge('invalid_phone')).toBe('발송 제한')
  })
})

function mixedHundred(): SmsBulkSearchCustomer[] {
  const rows: SmsBulkSearchCustomer[] = []
  for (let id = 1; id <= 38; id += 1) {
    rows.push(row({ customerId: id, canSend: true }))
  }
  for (let id = 39; id <= 70; id += 1) {
    rows.push(row({ customerId: id, canSend: false, blockedReason: 'no_phone', phone: null, phoneDisplay: '-' }))
  }
  for (let id = 71; id <= 90; id += 1) {
    rows.push(row({ customerId: id, canSend: false, blockedReason: 'opt_out' }))
  }
  for (let id = 91; id <= 100; id += 1) {
    rows.push(row({ customerId: id, canSend: false, blockedReason: 'invalid_phone' }))
  }
  return rows
}

describe('partitionAiSmsGroupCustomers', () => {
  it('keeps 38 sendable and 62 restricted from a mixed 100, ignoring duplicate ids', () => {
    const rows = mixedHundred()
    rows.push(row({ customerId: 1, canSend: true }))
    rows.push(row({ customerId: 80, canSend: false, blockedReason: 'opt_out' }))
    const split = partitionAiSmsGroupCustomers(rows)
    expect(split.sendable).toHaveLength(38)
    expect(split.restricted).toHaveLength(62)
    expect(split.restricted.filter((item) => item.blockedReason === 'no_phone')).toHaveLength(32)
    expect(split.restricted.filter((item) => item.blockedReason === 'opt_out')).toHaveLength(20)
  })

  it('treats a fully restricted result as zero sendable', () => {
    const split = partitionAiSmsGroupCustomers([
      row({ customerId: 1, canSend: false, blockedReason: 'no_phone' }),
      row({ customerId: 2, canSend: false, blockedReason: 'opt_out' }),
    ])
    expect(split.sendable).toHaveLength(0)
    expect(split.restricted).toHaveLength(2)
    expect(canCreateAiSmsGroup(0, 'token')).toBe(false)
  })
})

describe('selectedSendableCustomerIds', () => {
  it('selects every sendable customer across pages and ignores restricted ids', () => {
    const split = partitionAiSmsGroupCustomers(mixedHundred())
    const selected = selectedSendableCustomerIds(split.sendable, new Set())
    const firstPage = pageSlice(split.sendable, 0, SMS_AI_GROUP_LIST_PAGE_SIZE)
    expect(firstPage.pageItems).toHaveLength(38)
    expect(firstPage.pageCount).toBe(1)
    expect(selected).toHaveLength(38)
    expect(selected).not.toContain(39)

    const paged = pageSlice(split.sendable, 0, 20)
    expect(paged.pageItems).toHaveLength(20)
    expect(paged.pageCount).toBe(2)
    expect(selected).toHaveLength(38)

    const none = selectedSendableCustomerIds(split.sendable, new Set(split.sendable.map((item) => item.customerId)))
    expect(none).toHaveLength(0)
    expect(canCreateAiSmsGroup(none.length, 'token')).toBe(false)
    expect(canCreateAiSmsGroup(selected.length, null)).toBe(false)
    expect(canCreateAiSmsGroup(selected.length, 'token')).toBe(true)
  })
})

describe('summarizeAiSmsGroupListSelection', () => {
  it('selects only sendable customers by default', () => {
    const customers = [
      row({ customerId: 1, canSend: true }),
      row({ customerId: 2, canSend: false, blockedReason: 'no_phone' }),
      row({ customerId: 3, canSend: true }),
    ]
    const all = summarizeAiSmsGroupListSelection(customers, new Set())
    expect(all.displayedCount).toBe(3)
    expect(all.selectedCount).toBe(2)
    expect(all.selectedRestrictedCount).toBe(0)
    expect(all.displayedSendableCount).toBe(2)
    expect(all.displayedRestrictedCount).toBe(1)
    expect(all.allDisplayedSelected).toBe(true)

    const partial = summarizeAiSmsGroupListSelection(customers, new Set([1]))
    expect(partial.selectedCount).toBe(1)
    expect(partial.someDisplayedSelected).toBe(true)

    const none = summarizeAiSmsGroupListSelection(customers, new Set([1, 3]))
    expect(none.noneDisplayedSelected).toBe(true)
    expect(none.selectedCount).toBe(0)
  })
})