import { describe, expect, it } from 'vitest'
import {
  INSURER_SITES_SEED,
  insurerSiteBundledLogoPath,
} from '../../../../server/insurerSitesSeedData.js'
import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
import {
  CLAIM_WIZARD_INSURER_DISPLAY_NAMES,
  resolveClaimCompanyLogoPath,
  stripClaimCompanyParenthetical,
} from './claimCompanyInsurerLogo'

const seedSites: InsurerSite[] = INSURER_SITES_SEED.map((row, index) => ({
  id: index + 1,
  name: row.name,
  logoPath: insurerSiteBundledLogoPath(row.logoFile),
  category: row.category,
  isActive: true,
  salesUrl: row.salesUrl,
  homepageUrl: row.homepageUrl,
  disclosureUrl: row.disclosureUrl,
  claimUrl: row.claimUrl,
  sortOrder: row.sortOrder,
}))

describe('claimCompanyInsurerLogo', () => {
  it('strips parenthetical brand suffix for matching', () => {
    expect(stripClaimCompanyParenthetical('예별손해보험(구 MG손해보험)')).toBe('예별손해보험')
  })

  it('maps iM라이프 to bundle logo on claim screen', () => {
    expect(resolveClaimCompanyLogoPath('iM라이프', 'life', [])).toBe('/assets/insurers/im_life.png')
  })

  it('does not map AXA손보 to ace or aig assets', () => {
    const path = resolveClaimCompanyLogoPath('AXA손보', 'non_life', seedSites)
    expect(path).toBeUndefined()
  })

  it('maps 예별 parenthetical name to yebyeol brand logo', () => {
    expect(
      resolveClaimCompanyLogoPath('예별손해보험(구 MG손해보험)', 'non_life', seedSites),
    ).toBe('/assets/insurers/yebyeol_insurance.png')
  })

  it('resolves 33 bundle logos when insurer-sites list is empty (AXA text-only)', () => {
    let withLogo = 0
    for (const name of CLAIM_WIZARD_INSURER_DISPLAY_NAMES.life) {
      if (resolveClaimCompanyLogoPath(name, 'life', [])) withLogo += 1
    }
    for (const name of CLAIM_WIZARD_INSURER_DISPLAY_NAMES.nonLife) {
      if (name === 'AXA손보') {
        expect(resolveClaimCompanyLogoPath(name, 'non_life', [])).toBeUndefined()
        continue
      }
      expect(resolveClaimCompanyLogoPath(name, 'non_life', [])).toBeTruthy()
      withLogo += 1
    }
    expect(withLogo).toBe(33)
  })

  it('covers 34 claim wizard insurer names with logo or safe fallback', () => {
    const missing: string[] = []
    const mapped: Record<string, string | undefined> = {}

    for (const name of CLAIM_WIZARD_INSURER_DISPLAY_NAMES.life) {
      const logo = resolveClaimCompanyLogoPath(name, 'life', seedSites)
      mapped[name] = logo
      if (!logo) missing.push(name)
    }
    for (const name of CLAIM_WIZARD_INSURER_DISPLAY_NAMES.nonLife) {
      const logo = resolveClaimCompanyLogoPath(name, 'non_life', seedSites)
      mapped[name] = logo
      if (!logo && name !== 'AXA손보') missing.push(name)
    }

    expect(mapped['AXA손보']).toBeUndefined()
    expect(mapped['AIG손보']).toBe('/assets/insurers/aig_insurance.png')
    expect(missing).toEqual([])
  })
})