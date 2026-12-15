import { describe, expect, it } from 'vitest'
import { defaultSectionFlagsForRole, isWorkDashboardCardNavigable } from './workDashboardVisibility'
import { workDashboardLinks } from './workDashboardLinks'

describe('workDashboardVisibility', () => {
  it('USER sees all sections', () => {
    expect(defaultSectionFlagsForRole('USER').statusCards).toBe(true)
    expect(defaultSectionFlagsForRole('USER').customerStats).toBe(true)
  })

  it('GA_ADMIN hides FC workload cards', () => {
    expect(defaultSectionFlagsForRole('GA_ADMIN').statusCards).toBe(false)
    expect(defaultSectionFlagsForRole('GA_ADMIN').insurerNews).toBe(true)
  })

  it('status cards hidden for GA_STAFF', () => {
    expect(
      isWorkDashboardCardNavigable('todosToday', workDashboardLinks.todosToday, { role: 'GA_STAFF' }, null),
    ).toBe(false)
  })
})