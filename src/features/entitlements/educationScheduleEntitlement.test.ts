import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS, evaluateFeatureAccess } from './featureEntitlementPolicy'
import { resolveFeatureKeyFromPath } from './featureRoutePolicy'
import { resolveFeatureEntitlementRedirectPath } from './featureEntitlementGuard'

const FREE_GA = { hasActivePaidAccess: false, isGaMember: true }
const FREE_GENERAL = { hasActivePaidAccess: false, isGaMember: false }

describe('education schedule route entitlement', () => {
  it('does not redirect unpaid GA members to billing', () => {
    expect(resolveFeatureKeyFromPath('/education-schedule')).toBe(FEATURE_KEYS.EDUCATION_SCHEDULE)
    expect(evaluateFeatureAccess(FEATURE_KEYS.EDUCATION_SCHEDULE, FREE_GA).allowed).toBe(true)
    expect(resolveFeatureEntitlementRedirectPath('/education-schedule', FREE_GA)).toBeNull()
  })

  it('redirects public accounts away from the education schedule page', () => {
    expect(resolveFeatureEntitlementRedirectPath('/education-schedule', FREE_GENERAL)).toMatch(
      /public-account-restricted/,
    )
  })
})
