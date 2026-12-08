import { describe, expect, it } from 'vitest'
import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
import {
  resolveContactCardInsurerLogoPath,
  stripGeneralInsuranceNameSuffix,
} from './contactCardInsurerLogo'

function site(
  name: string,
  category: 'life' | 'non_life',
  logoPath: string,
  id = 1,
): InsurerSite {
  return {
    id,
    category,
    name,
    logoPath,
    salesUrl: '',
    homepageUrl: '',
    disclosureUrl: '',
    claimUrl: '',
    sortOrder: 1,
    isActive: true,
  }
}

describe('stripGeneralInsuranceNameSuffix', () => {
  it('이름 끝의 " 일반" 접미사를 제거한다', () => {
    expect(stripGeneralInsuranceNameSuffix('삼성화재 일반')).toBe('삼성화재')
  })

  it('접미사가 없으면 원문을 유지한다', () => {
    expect(stripGeneralInsuranceNameSuffix('삼성화재')).toBe('삼성화재')
  })
})

describe('resolveContactCardInsurerLogoPath', () => {
  const catalog = [
    site('삼성생명', 'life', '/assets/samsung-life.png', 1),
    site('KB손보', 'non_life', '/assets/kb-nonlife.png', 2),
    site('삼성화재', 'non_life', '/assets/samsung-fire.png', 3),
  ]

  it('생명 카테고리는 life 사이트에서 매칭한다', () => {
    expect(resolveContactCardInsurerLogoPath('LIFE', '삼성생명', catalog)).toBe('/assets/samsung-life.png')
  })

  it('손해 카테고리는 non_life 사이트에서 매칭한다', () => {
    expect(resolveContactCardInsurerLogoPath('NON_LIFE', 'KB손보', catalog)).toBe('/assets/kb-nonlife.png')
  })

  it('일반 카테고리는 " 일반" 제거 후 non_life에서 매칭한다', () => {
    expect(resolveContactCardInsurerLogoPath('GENERAL', '삼성화재 일반', catalog)).toBe(
      '/assets/samsung-fire.png',
    )
  })

  it('매칭되지 않으면 undefined', () => {
    expect(resolveContactCardInsurerLogoPath('LIFE', '없는보험사', catalog)).toBeUndefined()
    expect(resolveContactCardInsurerLogoPath('LIFE', '삼성생명', [])).toBeUndefined()
  })

  const extendedCatalog = [
    ...catalog,
    site('메트라이프', 'life', '/assets/metlife.png', 4),
    site('MG손해보험', 'non_life', '/assets/insurers/mg_insurance.png', 5),
    site('라이나생명', 'life', '/assets/insurers/lina_life.png', 6),
    site('DGB생명', 'life', '/assets/insurers/dgb_life.png', 7),
  ]

  it('메트라이프생명 alias로 life 사이트 로고를 찾는다', () => {
    expect(resolveContactCardInsurerLogoPath('LIFE', '메트라이프생명', extendedCatalog)).toBe(
      '/assets/metlife.png',
    )
  })

  it('iM라이프 보충 로고 (DGB생명 사이트와 구분)', () => {
    expect(resolveContactCardInsurerLogoPath('LIFE', 'iM라이프', extendedCatalog)).toBe(
      '/assets/insurers/im_life.png',
    )
  })

  it('라이나손보 보충 및 MG·에별솔해 예별 로고', () => {
    expect(resolveContactCardInsurerLogoPath('NON_LIFE', '라이나손해보험', extendedCatalog)).toBe(
      '/assets/insurers/lina_insurance.png',
    )
    expect(resolveContactCardInsurerLogoPath('NON_LIFE', 'MG손해보험', extendedCatalog)).toBe(
      '/assets/insurers/yebyeol_insurance.png',
    )
    expect(resolveContactCardInsurerLogoPath('NON_LIFE', '에별솔해(MG)', extendedCatalog)).toBe(
      '/assets/insurers/yebyeol_insurance.png',
    )
    expect(resolveContactCardInsurerLogoPath('LIFE', '라이나생명', extendedCatalog)).toBe(
      '/assets/insurers/lina_life.png',
    )
  })
})