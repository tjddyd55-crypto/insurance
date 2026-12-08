import { describe, expect, it } from 'vitest'
import {
  formatAiRecurringRuleLastRunStatusLabel,
  formatAiRecurringScheduleKst,
  summarizeAiRecurringKeywords,
} from './smsAiRecurringRuleListFormat'

describe('formatAiRecurringScheduleKst', () => {
  it('formats KST wall time as YYYY-MM-DD HH:mm', () => {
    expect(formatAiRecurringScheduleKst('2026-12-14T01:00:00.000Z')).toBe('2026-12-14 10:00')
  })

  it('returns em dash when missing', () => {
    expect(formatAiRecurringScheduleKst(null)).toBe('—')
  })

  it('uses 00:00 at KST midnight instead of 24:00', () => {
    expect(formatAiRecurringScheduleKst('2026-12-07T15:00:00.000Z')).toBe('2026-12-08 00:00')
  })
})

describe('formatAiRecurringRuleLastRunStatusLabel', () => {
  it('maps known automation statuses to Korean', () => {
    expect(formatAiRecurringRuleLastRunStatusLabel('COMPLETED')).toBe('완료')
    expect(formatAiRecurringRuleLastRunStatusLabel('PENDING_APPROVAL')).toBe('승인 대기')
    expect(formatAiRecurringRuleLastRunStatusLabel('PARTIAL')).toBe('일부 실패')
  })

  it('returns 실행 전 when absent', () => {
    expect(formatAiRecurringRuleLastRunStatusLabel(null)).toBe('실행 전')
  })

  it('passes through unknown values', () => {
    expect(formatAiRecurringRuleLastRunStatusLabel('CUSTOM')).toBe('CUSTOM')
  })
})

describe('summarizeAiRecurringKeywords', () => {
  it('joins keywords for card subtitle', () => {
    expect(summarizeAiRecurringKeywords(['a', 'b'])).toBe('a, b')
  })
})