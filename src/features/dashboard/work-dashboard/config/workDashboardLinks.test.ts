import { describe, expect, it } from 'vitest'
import { gaNoticesListHref, reminderWithin30Href, workDashboardLinks } from './workDashboardLinks'

describe('workDashboardLinks', () => {
  it('maps status cards to filtered list routes', () => {
    expect(workDashboardLinks.todosToday).toBe('/todos?quick=today&status=pending')
    expect(workDashboardLinks.claimRequestsNew).toContain('status=requested')
    expect(workDashboardLinks.unreadNewsletters).toContain('newsletter=1')
    expect(workDashboardLinks.customersAll).toContain('contractStatus=ALL')
    expect(workDashboardLinks.customersUncontracted).toContain('contractStatus=UNCONTRACTED')
    expect(workDashboardLinks.customersAppLinked).toContain('contractStatus=ALL')
    expect(workDashboardLinks.birthdayToday).toContain('birthdayToday=1')
    expect(workDashboardLinks.insuranceClaimDrafts).toContain('status=draft')
  })

  it('builds schedule day URL with encoded date', () => {
    expect(workDashboardLinks.scheduleToday('2026-12-15')).toBe('/schedule/day?date=2026-12-15')
  })

  it('reminder deep links include the 30-day window', () => {
    const href = reminderWithin30Href('car_expiry', '2026-12-15')
    expect(href).toContain('/notifications/all')
    expect(href).toContain('from=2026-12-15')
    expect(href).toContain('to=2027-01-14')
  })

  it('ga notice list href is limited to admin roles', () => {
    expect(gaNoticesListHref('USER')).toBeNull()
    expect(gaNoticesListHref('GA_STAFF')).toBeNull()
    expect(gaNoticesListHref('GA_ADMIN')).toBe('/ga-admin/notices')
    expect(gaNoticesListHref('SUPER_ADMIN')).toBe('/admin/notices')
  })
})