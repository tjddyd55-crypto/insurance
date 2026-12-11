import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_FAVORITE_CATALOG_IDS,
  getFavoriteCatalogIds,
  setFavoriteCatalogIds,
  toggleFavoriteCatalogId,
} from './favoriteRepository'
import { COVERAGE_SIMULATOR_PREVIEW_MOBILE_USER_KEY } from './scenarioRepository'

const USER = COVERAGE_SIMULATOR_PREVIEW_MOBILE_USER_KEY
const KEY = 'coverage-simulator-preview-mobile:favorites:v1'

describe('favoriteRepository', () => {
  beforeEach(() => {
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', {
      getItem(k: string) {
        return store[k] ?? null
      },
      setItem(k: string, v: string) {
        store[k] = v
      },
      removeItem(k: string) {
        delete store[k]
      },
      clear() {
        for (const key of Object.keys(store)) delete store[key]
      },
    })
    localStorage.clear()
  })

  it('returns default favorites when never persisted', () => {
    expect(getFavoriteCatalogIds(USER)).toEqual([...DEFAULT_FAVORITE_CATALOG_IDS])
  })

  it('toggleFavoriteCatalogId add and remove', () => {
    const afterAdd = toggleFavoriteCatalogId(USER, 'chemo')
    expect(afterAdd).toContain('chemo')
    const afterRemove = toggleFavoriteCatalogId(USER, 'chemo')
    expect(afterRemove).not.toContain('chemo')
  })

  it('deduplicates on save', () => {
    const saved = setFavoriteCatalogIds(USER, ['a', 'a', 'b'])
    expect(saved).toEqual(['a', 'b'])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['a', 'b'])
  })

  it('keeps preview mobile favorites off the CRM key', () => {
    expect(setFavoriteCatalogIds('unknown', ['x'])).toEqual(['x'])
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('persists CRM user favorites in localStorage', () => {
    const crmKey = 'coverage-simulator:favorites:v1:user-42'
    const saved = toggleFavoriteCatalogId('user-42', 'chemo')
    expect(saved).toContain('chemo')
    expect(JSON.parse(localStorage.getItem(crmKey)!)).toEqual(saved)
    expect(getFavoriteCatalogIds('user-42')).toEqual(saved)
    const removed = toggleFavoriteCatalogId('user-42', 'nursing')
    expect(removed).not.toContain('nursing')
    expect(getFavoriteCatalogIds('user-42')).toEqual(removed)
  })
})
