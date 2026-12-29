// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

let isMobileLayout = false

vi.mock('../../../hooks/useIsMobile', () => ({
  default: () => isMobileLayout,
}))

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { role: 'GA' } }),
}))

vi.mock('./InsuranceClaimSubnav', () => ({
  default: () => null,
}))

import ClaimPageShell from './ClaimPageShell'

describe('ClaimPageShell platform modifiers', () => {
  afterEach(() => {
    isMobileLayout = false
  })

  it('applies insurance-claim-page--pc when useIsMobile is false', () => {
    isMobileLayout = false
    const html = renderToStaticMarkup(
      <ClaimPageShell title="청구">
        <div data-testid="child" />
      </ClaimPageShell>,
    )
    expect(html).toContain('insurance-claim-page--pc')
    expect(html).not.toContain('insurance-claim-page--mobile')
  })

  it('applies insurance-claim-page--mobile when useIsMobile is true', () => {
    isMobileLayout = true
    const html = renderToStaticMarkup(
      <ClaimPageShell title="청구">
        <div />
      </ClaimPageShell>,
    )
    expect(html).toContain('insurance-claim-page--mobile')
    expect(html).not.toContain('insurance-claim-page--pc')
  })
})