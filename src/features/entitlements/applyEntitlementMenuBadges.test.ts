import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'
import { applyEntitlementMenuBadges } from './applyEntitlementMenuBadges'
import type { GaTenantDashboardMenuEntry } from '../dashboard/gaTenantMenu'
import { FEATURE_KEYS } from './featureEntitlementPolicy'

const FREE_GENERAL = { hasActivePaidAccess: false, isGaMember: false }

function firstLink(entries: GaTenantDashboardMenuEntry[]) {
  const entry = entries[0]
  assert.ok(entry?.type === 'link')
  return entry
}

describe('applyEntitlementMenuBadges', () => {
  it('keeps menu paths visible and adds paid badge for blocked features', () => {
    const entries = applyEntitlementMenuBadges(
      [{ type: 'link', label: '고객관리', path: '/customers' }],
      FREE_GENERAL,
    )
    expect(firstLink(entries).path).toBe('/customers')
    expect(firstLink(entries).badge).toBe('유료')
    expect(firstLink(entries).entitlementBlocked).toBe(true)
    expect(firstLink(entries).featureKey).toBe(FEATURE_KEYS.CUSTOMERS)
  })

  it('does not badge free features', () => {
    const entries = applyEntitlementMenuBadges(
      [{ type: 'link', label: '할 일', path: '/todos' }],
      FREE_GENERAL,
    )
    expect(firstLink(entries).badge).toBeUndefined()
    expect(firstLink(entries).entitlementBlocked).toBeUndefined()
  })

  it('does not badge paid features when access is allowed', () => {
    const entries = applyEntitlementMenuBadges(
      [{ type: 'link', label: '고객관리', path: '/customers' }],
      { hasActivePaidAccess: true, isGaMember: true },
    )
    expect(firstLink(entries).badge).toBeUndefined()
    expect(firstLink(entries).entitlementBlocked).toBeUndefined()
  })

  it('uses board scope for dynamic newsletter boards', () => {
    const entries = applyEntitlementMenuBadges(
      [{ type: 'link', label: '공용안내', path: '/portal/boards/shared-news' }],
      FREE_GENERAL,
      [{ path: '/portal/boards/shared-news', boardScope: 'global' }],
    )
    expect(firstLink(entries).badge).toBeUndefined()

    const gaEntries = applyEntitlementMenuBadges(
      [{ type: 'link', label: '내부공지', path: '/portal/boards/internal-news' }],
      FREE_GENERAL,
      [{ path: '/portal/boards/internal-news', boardScope: 'ga' }],
    )
    expect(firstLink(gaEntries).badge).toBe('GA 전용')
    expect(firstLink(gaEntries).entitlementReason).toBe('ga_required')
  })
})
