import { describe, expect, it } from 'vitest'
import {
  scheduleNeedsWeekdays,
  toggleAiRecurringWeekday,
} from './smsAiRecurringWeekdays'

describe('toggleAiRecurringWeekday', () => {
  it('adds and removes weekdays preserving Monday=1', () => {
    expect(toggleAiRecurringWeekday([], 1)).toEqual([1])
    expect(toggleAiRecurringWeekday([1, 3], 1)).toEqual([3])
    expect(toggleAiRecurringWeekday([1, 3], 5)).toEqual([1, 3, 5])
  })
})

describe('scheduleNeedsWeekdays', () => {
  it('is true for weekly schedules only', () => {
    expect(scheduleNeedsWeekdays('weekly')).toBe(true)
    expect(scheduleNeedsWeekdays('daily')).toBe(false)
    expect(scheduleNeedsWeekdays('monthly')).toBe(false)
  })
})