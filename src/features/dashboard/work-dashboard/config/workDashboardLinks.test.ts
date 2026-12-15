import { describe, expect, it } from 'vitest'
import { workDashboardLinks } from './workDashboardLinks'

describe('workDashboardLinks', () => {
  it('maps status cards to filtered list routes', () => {
    expect(workDashboardLinks.todosToday).toBe('/todos?quick=today')
    expect(workDashboardLinks.claimRequestsNew).toContain('status=requested')
    expect(workDashboardLinks.unreadNewsletters).toContain('newsletter=1')
    expect(workDashboardLinks.customersUncontracted).toContain('contractStatus=UNCONTRACTED')
    expect(workDashboardLinks.birthdayToday).toContain('birthdayToday=1')
    expect(workDashboardLinks.insuranceClaimDrafts).toContain('status=draft')
  })

  it('builds schedule day URL with encoded date', () => {
    expect(workDashboardLinks.scheduleToday('2026-12-15')).toBe('/schedule/day?date=2026-12-15')
  })

  it('reminder deep links use notifications all tab', () => {
    expect(workDashboardLinks.ageWithin30).toContain('/notifications/all')
    expect(workDashboardLinks.expiryWithin30).toContain('car_expiry')
  })
})