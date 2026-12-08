import { describe, expect, it } from 'vitest'
import {
  findNewsletterInsurerLogo,
  resolveInsurerLogoWithSupplements,
} from './newsletterInsurerLogo'
import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'

const site = (
  name: string,
  logoPath = '/logo.png',
  category: 'life' | 'non_life' = 'non_life',
): InsurerSite => ({
  id: 1,
  name,
  logoPath,
  category,
  isActive: true,
  salesUrl: '',
  homepageUrl: '',
  disclosureUrl: '',
  claimUrl: '',
  sortOrder: 0,
})

describe('newsletter insurer logo', () => {
  it('matches catalog aliases without mixing life and non-life', () => {
    expect(
      findNewsletterInsurerLogo({ insurerName: 'KB손보' }, [
        site('KB손해보험'),
        site('KB라이프', '/life.png', 'life'),
      ]),
    ).toBe('/logo.png')
    expect(findNewsletterInsurerLogo({ insurerName: 'KB라이프' }, [site('KB손해보험')])).toBeUndefined()
  })
  it('rejects board content, ambiguous matches and foreign URLs', () => {
    expect(
      findNewsletterInsurerLogo({ insurerName: 'KB손보', sourceKind: 'GA' }, [site('KB손보')]),
    ).toBeUndefined()
    expect(
      findNewsletterInsurerLogo({ insurerName: 'KB손보' }, [site('KB손보'), site('KB손해보험')]),
    ).toBeUndefined()
    expect(
      findNewsletterInsurerLogo({ insurerName: 'KB손보' }, [
        site('KB손보', '//foreign.example/logo.png'),
      ]),
    ).toBeUndefined()
  })
})

describe('resolveInsurerLogoWithSupplements', () => {
  const lifeSites = [
    site('메트라이프', '/assets/metlife.png', 'life'),
    site('신한라이프', '/assets/shinhan.png', 'life'),
    site('IBK연금보험', '/assets/ibk.png', 'life'),
    site('라이나생명', '/assets/insurers/lina_life.png', 'life'),
    site('DGB생명', '/assets/insurers/dgb_life.png', 'life'),
  ]
  const nonLifeSites = [
    site('MG손해보험', '/assets/insurers/mg_insurance.png'),
    site('KB손해보험', '/assets/kb.png'),
  ]

  it('alias로 사이트명과 매칭한다 (메트라이프·신한라이프·IBK연금)', () => {
    expect(resolveInsurerLogoWithSupplements('메트라이프생명', lifeSites, 'life')).toBe(
      '/assets/metlife.png',
    )
    expect(resolveInsurerLogoWithSupplements('신한라이프생명', lifeSites, 'life')).toBe(
      '/assets/shinhan.png',
    )
    expect(resolveInsurerLogoWithSupplements('IBK연금보험', lifeSites, 'life')).toBe('/assets/ibk.png')
  })

  it('iM라이프는 사이트가 없을 때 life 번들 보충 로고를 쓴다', () => {
    expect(resolveInsurerLogoWithSupplements('iM라이프', lifeSites, 'life')).toBe(
      '/assets/insurers/im_life.png',
    )
    expect(resolveInsurerLogoWithSupplements('DGB생명', lifeSites, 'life')).toBe(
      '/assets/insurers/dgb_life.png',
    )
  })

  it('라이나손보는 non_life 번들 보충이며 라이나생명과 섞이지 않는다', () => {
    expect(resolveInsurerLogoWithSupplements('라이나손해보험', [], 'non_life')).toBe(
      '/assets/insurers/lina_insurance.png',
    )
    expect(resolveInsurerLogoWithSupplements('라이나생명', lifeSites, 'life')).toBe(
      '/assets/insurers/lina_life.png',
    )
  })

  it('MG손보 계열은 사이트 mg 로고 대신 예별 브랜드 로고를 쓴다', () => {
    expect(resolveInsurerLogoWithSupplements('MG손해보험', nonLifeSites, 'non_life')).toBe(
      '/assets/insurers/yebyeol_insurance.png',
    )
    expect(resolveInsurerLogoWithSupplements('예별손해보험', nonLifeSites, 'non_life')).toBe(
      '/assets/insurers/yebyeol_insurance.png',
    )
    expect(resolveInsurerLogoWithSupplements('에별솔해(MG)', nonLifeSites, 'non_life')).toBe(
      '/assets/insurers/yebyeol_insurance.png',
    )
    expect(findNewsletterInsurerLogo({ insurerName: 'MG손해보험' }, nonLifeSites)).toBe(
      '/assets/insurers/mg_insurance.png',
    )
  })

  it('기존 KB alias 회귀 없음', () => {
    expect(resolveInsurerLogoWithSupplements('KB손해보험', nonLifeSites, 'non_life')).toBe(
      '/assets/kb.png',
    )
  })
})