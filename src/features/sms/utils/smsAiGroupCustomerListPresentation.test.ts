import { describe, expect, it } from 'vitest'

import {
  formatSmsAiGroupRestrictionBadge,
  formatSmsSangnyeongDdayDisplay,
  inferAiSmsGroupAgeColumnLabel,
  summarizeAiSmsGroupListSelection,
} from './smsAiGroupCustomerListPresentation'
import type { SmsBulkSearchCustomer } from '../types/smsBulkRecipient.types'

function row(overrides: Partial<SmsBulkSearchCustomer> & { customerId: number }): SmsBulkSearchCustomer {
  return {
    customerId: overrides.customerId,
    name: overrides.name ?? '테스트',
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
    expect(formatSmsAiGroupRestrictionBadge('invalid_phone')).toBe('발송 제한')
  })
})

describe('summarizeAiSmsGroupListSelection', () => {
  it('counts selected vs displayed and sendable split', () => {
    const customers = [
      row({ customerId: 1, canSend: true }),
      row({ customerId: 2, canSend: false, blockedReason: 'no_phone' }),
      row({ customerId: 3, canSend: true }),
    ]
    const all = summarizeAiSmsGroupListSelection(customers, new Set())
    expect(all.displayedCount).toBe(3)
    expect(all.selectedCount).toBe(3)
    expect(all.displayedSendableCount).toBe(2)
    expect(all.displayedRestrictedCount).toBe(1)
    expect(all.allDisplayedSelected).toBe(true)

    const partial = summarizeAiSmsGroupListSelection(customers, new Set([2]))
    expect(partial.selectedCount).toBe(2)
    expect(partial.selectedRestrictedCount).toBe(0)
    expect(partial.someDisplayedSelected).toBe(true)

    const none = summarizeAiSmsGroupListSelection(customers, new Set([1, 2, 3]))
    expect(none.noneDisplayedSelected).toBe(true)
    expect(none.selectedCount).toBe(0)
  })
})