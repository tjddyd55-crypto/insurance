import { describe, expect, it } from 'vitest'
import { resolveFeatureKeyFromPath } from './featureRoutePolicy'
import { FEATURE_KEYS } from './featureEntitlementPolicy'

describe('featureRoutePolicy newsletter boards', () => {
  it('uses the fixed public slug and treats unknown encoded slugs as GA until scope is resolved', () => {
    expect(resolveFeatureKeyFromPath('/portal/boards/shared-news')).toBe(FEATURE_KEYS.SHARED_NEWSLETTER)
    expect(resolveFeatureKeyFromPath('/portal/boards/%EA%B3%B5%EC%9A%A9-%EC%86%8C%EC%8B%9D%EC%A7%80')).toBe(
      FEATURE_KEYS.GA_NEWSLETTER_BOARD,
    )
  })

  it('uses the server-supplied scope for an encoded board slug', () => {
    const path = '/portal/boards/%EA%B3%B5%EC%9A%A9-%EC%86%8C%EC%8B%9D%EC%A7%80'
    expect(resolveFeatureKeyFromPath(path, { newsletterBoardScope: 'ga' })).toBe(FEATURE_KEYS.GA_NEWSLETTER_BOARD)
    expect(resolveFeatureKeyFromPath(path, { newsletterBoardScope: 'global' })).toBe(FEATURE_KEYS.SHARED_NEWSLETTER)
  })

  it('uses confirmed GA scope ahead of the fixed public-slug fallback', () => {
    expect(resolveFeatureKeyFromPath('/portal/boards/shared-news', { newsletterBoardScope: 'ga' })).toBe(
      FEATURE_KEYS.GA_NEWSLETTER_BOARD,
    )
  })

  it('defaults unknown dynamic boards to GA newsletter board feature', () => {
    expect(resolveFeatureKeyFromPath('/portal/boards/unknown-board')).toBe(
      FEATURE_KEYS.GA_NEWSLETTER_BOARD,
    )
  })
})

describe('featureRoutePolicy education schedule', () => {
  it('maps the education schedule path to a GA-only unpaid-readable feature', () => {
    expect(resolveFeatureKeyFromPath('/education-schedule')).toBe(FEATURE_KEYS.EDUCATION_SCHEDULE)
    expect(resolveFeatureKeyFromPath('/education-schedule/')).toBe(FEATURE_KEYS.EDUCATION_SCHEDULE)
  })
})
