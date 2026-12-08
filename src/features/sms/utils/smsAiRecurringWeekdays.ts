export const AI_RECURRING_WEEKDAY_OPTIONS = [
  { value: 1, label: '월' },
  { value: 2, label: '화' },
  { value: 3, label: '수' },
  { value: 4, label: '목' },
  { value: 5, label: '금' },
  { value: 6, label: '토' },
  { value: 7, label: '일' },
] as const

export function toggleAiRecurringWeekday(weekdays: number[], day: number): number[] {
  const d = Number(day)
  if (!Number.isInteger(d) || d < 1 || d > 7) {
    return weekdays
  }
  const set = new Set(weekdays)
  if (set.has(d)) {
    set.delete(d)
  } else {
    set.add(d)
  }
  return [...set].sort((a, b) => a - b)
}

export function scheduleNeedsWeekdays(scheduleType: string): boolean {
  return scheduleType === 'weekly' || scheduleType === 'biweekly' || scheduleType === 'every_n_weeks'
}

export function scheduleNeedsMonthDay(scheduleType: string): boolean {
  return scheduleType === 'monthly'
}

export function scheduleNeedsIntervalN(scheduleType: string): boolean {
  return scheduleType === 'every_n_days' || scheduleType === 'every_n_weeks'
}

export function scheduleNeedsAnchorStartDate(scheduleType: string): boolean {
  return scheduleType === 'biweekly'
}