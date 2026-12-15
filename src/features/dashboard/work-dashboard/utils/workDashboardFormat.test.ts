import { describe, expect, it } from 'vitest'
import { formatCount, readSectionData, scheduleItemTimeLabel, todoStatusBadge } from './workDashboardFormat'

describe('workDashboardFormat', () => {
  it('formatCount shows dash for invalid values', () => {
    expect(formatCount(null, '건')).toBe('-')
    expect(formatCount(3, '건')).toBe('3 건')
  })

  it('readSectionData returns null unless ok', () => {
    expect(readSectionData({ a: { status: 'error' } }, 'a')).toBeNull()
    expect(readSectionData({ a: { status: 'ok', data: { n: 1 } } }, 'a')).toEqual({ n: 1 })
  })

  it('scheduleItemTimeLabel handles all-day', () => {
    expect(scheduleItemTimeLabel('2026-01-01T09:00:00+09:00', true)).toBe('종일')
    expect(scheduleItemTimeLabel('2026-01-01T09:30:00+09:00', false)).toBe('09:30')
  })

  it('todoStatusBadge reflects overdue', () => {
    expect(todoStatusBadge('completed', '2026-12-15', '2026-12-10').tone).toBe('done')
    expect(todoStatusBadge('pending', '2026-12-15', '2026-12-01').label).toBe('지연됨')
  })
})