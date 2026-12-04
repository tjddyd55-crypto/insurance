import { describe, expect, it } from 'vitest'
import { findNewsletterInsurerLogo } from './newsletterInsurerLogo'
import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
const site = (name: string, logoPath = '/logo.png'): InsurerSite => ({ id: 1, name, logoPath, category: 'non_life', isActive: true, salesUrl: '', homepageUrl: '', disclosureUrl: '', claimUrl: '', sortOrder: 0 })
describe('newsletter insurer logo', () => {
  it('matches catalog aliases without mixing life and non-life', () => {
    expect(findNewsletterInsurerLogo({ insurerName: 'KB손보' }, [site('KB손해보험'), site('KB라이프', '/life.png')])).toBe('/logo.png')
    expect(findNewsletterInsurerLogo({ insurerName: 'KB라이프' }, [site('KB손해보험')])).toBeUndefined()
  })
  it('rejects board content, ambiguous matches and foreign URLs', () => {
    expect(findNewsletterInsurerLogo({ insurerName: 'KB손보', sourceKind: 'GA' }, [site('KB손보')])).toBeUndefined()
    expect(findNewsletterInsurerLogo({ insurerName: 'KB손보' }, [site('KB손보'), site('KB손해보험')])).toBeUndefined()
    expect(findNewsletterInsurerLogo({ insurerName: 'KB손보' }, [site('KB손보', '//foreign.example/logo.png')])).toBeUndefined()
  })
})
