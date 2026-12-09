import { describe, expect, it } from 'vitest'
import { isActivePcNavigationPath } from '../../../components/layout/pcNavigationUtils'
import { claimIndexTab } from './InsuranceClaimSubnav'

describe('claim index navigation', () => {
  it.each([
    ['/insurance-claim/new', '', 'new'],
    ['/insurance-claim/cases/8', '?step=info', 'new'],
    ['/insurance-claim/cases/8/detail', '', 'history'],
    ['/insurance-claim/requests/8', '', 'history'],
    ['/claim-requests', '?claimTab=inbox', 'inbox'],
    ['/claim-requests', '', 'management'],
  ])('selects the correct tab and keeps the top menu active for %s%s', (path, search, tab) => {
    expect(claimIndexTab(path, search)).toBe(tab)
    expect(isActivePcNavigationPath(path, '/insurance-claim/new', search)).toBe(true)
  })

  it('does not mark customer news as claim management', () => {
    expect(isActivePcNavigationPath('/claim-requests', '/insurance-claim/new', '?claimTab=news-all')).toBe(false)
  })
})
