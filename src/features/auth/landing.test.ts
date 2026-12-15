import { describe, expect, it } from 'vitest'

import { GA_ADMIN_LANDING_PATH, resolveAuthLandingPath } from './landing'

describe('resolveAuthLandingPath', () => {
  it('USER lands on dashboard on PC and mobile', () => {
    expect(resolveAuthLandingPath(false, 'USER')).toBe('/dashboard')
    expect(resolveAuthLandingPath(true, 'USER')).toBe('/dashboard')
  })

  it('SUPER_ADMIN lands on dashboard', () => {
    expect(resolveAuthLandingPath(false, 'SUPER_ADMIN')).toBe('/dashboard')
  })

  it('GA_ADMIN lands on GA admin workspace', () => {
    expect(resolveAuthLandingPath(false, 'GA_ADMIN')).toBe(GA_ADMIN_LANDING_PATH)
  })

  it('GA_STAFF lands on insurer contacts', () => {
    expect(resolveAuthLandingPath(false, 'GA_STAFF')).toBe('/insurance/contacts')
  })

  it('INSURER_MANAGER lands on insurer news', () => {
    expect(resolveAuthLandingPath(false, 'INSURER_MANAGER')).toBe('/insurer/news')
  })

  it('LOSS_ADJUSTER lands on adjuster news', () => {
    expect(resolveAuthLandingPath(false, 'LOSS_ADJUSTER')).toBe('/adjuster/news')
  })

  it('unknown or missing role falls back to dashboard', () => {
    expect(resolveAuthLandingPath(false, undefined)).toBe('/dashboard')
    expect(resolveAuthLandingPath(false, 'CUSTOM')).toBe('/dashboard')
  })
})