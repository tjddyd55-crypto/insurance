import { describe, it, expect, vi } from 'vitest'
import { calculateInsuranceAgeFromBirthDate, calculateInsuranceAgeFromRrn, formatLocalYmd } from './insuranceAge'
import { getSangnyeongDday, resolveCustomerInsuranceMetrics } from '../../../../shared/customerInsuranceMetrics.js'

describe('shared insurance age and next maturity date', () => {
  it.each([
    ['1986-01-15', '2026-07-14', 40, '2026-07-15'],
    ['1986-01-15', '2026-07-15', 41, '2026-07-15'],
    ['1986-01-15', '2026-12-08', 41, '2027-07-15'],
    ['1986-10-15', '2026-02-01', 39, '2026-04-15'],
    ['1986-10-15', '2026-04-15', 40, '2026-04-15'],
    ['1986-10-15', '2026-10-15', 40, '2027-04-15'],
    // Preserve the existing JS calendar overflow convention at month ends.
    ['1986-08-31', '2026-12-31', 40, '2027-03-03'],
    ['2000-02-29', '2027-02-28', 27, '2027-09-01'],
    ['2000-02-29', '2028-02-29', 28, '2028-08-29'],
  ])('%s on %s', (birth, today, age, maturity) => {
    const local = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
    const result = calculateInsuranceAgeFromBirthDate(local(birth), local(today))
    expect(result.insuranceAge).toBe(age)
    expect(formatLocalYmd(result.maturityDate)).toBe(maturity)
    expect(result.maturityDate.getTime()).toBeGreaterThanOrEqual(local(today).getTime())
  })
  it('recomputes stale stored values consistently for SMS and UI', () => {
    const today = new Date(2026, 11, 8)
    const metrics = resolveCustomerInsuranceMetrics({ ssn: '8601151', insurance_age: 0, next_age_date: '2026-07-15' }, today)
    const ui = calculateInsuranceAgeFromRrn('8601151', today)!
    expect(metrics.insuranceAge).toBe(ui.insuranceAge)
    expect(metrics.maturityYmd).toBe(formatLocalYmd(ui.maturityDate))
  })
  it('uses the Korean calendar date at the UTC midnight boundary', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-07-14T16:00:00Z'))
      const metrics = resolveCustomerInsuranceMetrics({ ssn: '8601151' })
      expect(metrics.insuranceAge).toBe(41)
      expect(metrics.maturityYmd).toBe('2026-07-15')
      expect(getSangnyeongDday(metrics.maturityYmd)).toBe(0)
    } finally { vi.useRealTimers() }
  })
  it('retains D-day zero so date-triggered automation can run on the maturity day', () => {
    const today = new Date(2026, 6, 15)
    const metrics = resolveCustomerInsuranceMetrics({ ssn: '8601151' }, today)
    expect(getSangnyeongDday(metrics.maturityYmd, today)).toBe(0)
  })
  it('rejects invalid dates and retains supported foreign resident codes', () => {
    expect(calculateInsuranceAgeFromRrn('9902311')).toBeNull()
    expect(calculateInsuranceAgeFromRrn('8601155')?.birthDate.getFullYear()).toBe(1986)
  })
})
