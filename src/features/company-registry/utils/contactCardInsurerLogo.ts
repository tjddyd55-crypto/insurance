import { resolveInsurerLogoWithSupplements } from '../../insurer-news/utils/newsletterInsurerLogo'
import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
import type { InsuranceCategory } from '../domain/insuranceConstants'

const GENERAL_NAME_SUFFIX = ' 일반'

/** 일반보험 디렉터리명에서 로고 매칭용 접미사(` 일반`)를 제거한다. */
export function stripGeneralInsuranceNameSuffix(companyName: string): string {
  const trimmed = companyName.trimEnd()
  if (trimmed.endsWith(GENERAL_NAME_SUFFIX)) {
    return trimmed.slice(0, -GENERAL_NAME_SUFFIX.length).trimEnd()
  }
  return trimmed
}

function insurerSitesForLogoCategory(
  category: InsuranceCategory,
  insurerSites: readonly InsurerSite[],
): InsurerSite[] {
  if (category === 'LIFE') {
    return insurerSites.filter((site) => site.category === 'life')
  }
  if (category === 'NON_LIFE' || category === 'GENERAL') {
    return insurerSites.filter((site) => site.category === 'non_life')
  }
  return []
}

/**
 * 원수사 연락처 카드 제목용 로고 경로. 계정관리(UserInsurerAccountsPanel)와 동일한
 * resolveInsurerLogoWithSupplements·사이트 필터 규칙을 따른다. 일반(GENERAL) 탭은 이름 끝 ` 일반` 제거 후 손해 사이트에서 매칭한다.
 */
export function resolveContactCardInsurerLogoPath(
  category: InsuranceCategory,
  companyName: string,
  insurerSites: readonly InsurerSite[],
): string | undefined {
  const trimmedName = companyName.trim()
  if (!trimmedName) {
    return undefined
  }

  const lookupName =
    category === 'GENERAL' ? stripGeneralInsuranceNameSuffix(trimmedName) : trimmedName
  if (!lookupName) {
    return undefined
  }

  const scopedSites = insurerSitesForLogoCategory(category, insurerSites)
  const logoCategory = category === 'LIFE' ? 'life' : 'non_life'
  return resolveInsurerLogoWithSupplements(lookupName, scopedSites, logoCategory)
}
