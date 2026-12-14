import type { InsurerSite, InsurerSiteCategory } from '../../insurer-sites/api/insurerSitesApi'
import { canonicalInsuranceCategoryForFilter } from './categoryUtils'
import type { InsuranceCategory } from './insuranceConstants'
import { buildStaticCompanyCode, isPersistedDirectoryCompanyCode } from './companyCode'
import type { ContactCompanyCardDraft } from './contactCardWorkspaceModel'
import type { CompanyDirectoryEntry, InsuranceCompanyOption } from './types'
import { buildCompanyOptions } from './contactCardWorkspaceModel'

function normalizeCompanyName(value: string): string {
  return String(value ?? '').trim().normalize('NFKC')
}

// Known aliases only; never collapse different insurers by a generic suffix rule.
const LIFE_ALIAS_GROUPS = [
  ['처브생명', '처브라이프', '처브라이프생명'],
  ['미래에셋', '미래에셋생명'],
  ['메트라이프', '메트라이프생명'],
  ['신한라이프', '신한라이프생명'],
  ['IBK연금', 'IBK연금보험', 'IBK라이프'],
  ['KB라이프', 'KB라이프생명'],
  ['AIA생명', 'AIA라이프'],
]

function pickerIdentity(category: InsuranceCategory, name: string): string {
  const key = normalizeCompanyName(name).replace(/\s+/g, '').toLowerCase()
  if (category !== 'LIFE') return key
  const group = LIFE_ALIAS_GROUPS.find((names) =>
    names.some((alias) => alias.toLowerCase() === key),
  )
  return group ? group[0].toLowerCase() : key
}

function insurerSiteCategoryToInsurance(category: InsurerSiteCategory): InsuranceCategory {
  return category === 'life' ? 'LIFE' : 'NON_LIFE'
}

function insuranceCategoryToInsurerSite(category: InsuranceCategory): InsurerSiteCategory | null {
  if (category === 'LIFE') return 'life'
  if (category === 'NON_LIFE') return 'non_life'
  return null
}

export type CatalogSiteDirectoryBinding = {
  companyCode: string
  companyName: string
  companyId: number | null
  customerCenter: string
  ambiguousDirectoryMatches: number
}

/** 카탈로그 보험사명과 디렉터리 마스터를 1:1로만 연결한다. 동일 이름 중복 마스터는 STATIC으로 신규 저장한다. */
export function resolveCatalogSiteDirectoryBinding(
  directory: CompanyDirectoryEntry[],
  category: InsuranceCategory,
  siteName: string,
): CatalogSiteDirectoryBinding {
  const staticCode = buildStaticCompanyCode(category, siteName)
  const filterKey = canonicalInsuranceCategoryForFilter(category)
  const nameKey = normalizeCompanyName(siteName)
  const matches =
    filterKey == null
      ? []
      : directory.filter(
          (entry) =>
            canonicalInsuranceCategoryForFilter(entry.category, entry.name ?? '') === filterKey &&
            normalizeCompanyName(entry.name) === nameKey,
        )

  if (matches.length === 1) {
    const entry = matches[0]
    return {
      companyCode: entry.companyCode,
      companyName: entry.name,
      companyId: entry.id > 0 ? entry.id : null,
      customerCenter: entry.customerCenter?.trim() || '',
      ambiguousDirectoryMatches: 0,
    }
  }

  return {
    companyCode: staticCode,
    companyName: siteName,
    companyId: null,
    customerCenter: '',
    ambiguousDirectoryMatches: matches.length,
  }
}

/**
 * 신규 카드 보험회사 선택 SSOT: 전역 설계사이트 카탈로그(`/api/insurer-sites`).
 * GA 디렉터리는 **이름·종류가 정확히 일치하는 단일 마스터**만 companyCode에 반영한다.
 */
export function buildInsuranceCompanyPickerOptions(
  directory: CompanyDirectoryEntry[],
  insurerCatalog: InsurerSite[],
  category: InsuranceCategory,
  includeGeneralCandidates = false,
): InsuranceCompanyOption[] {
  const siteCategory = insuranceCategoryToInsurerSite(category)
  if (!siteCategory) {
    const existing = buildCompanyOptions(directory, category)
    if (!includeGeneralCandidates) return existing
    // 일반보험은 별도 master/category. 기존 원수사 표준 일반 명칭 4종만 미등록 후보로 제공.
    const names = ['삼성화재 일반', '현대해상 일반', 'KB손보 일반', 'DB손보 일반']
    const normalize = (name: string) => name.replace(/\s|일반보험|일반/g, '').replace(/손해보험/g, '손보')
    const known = new Set(existing.map((row) => normalize(row.name)))
    return [...existing, ...names.filter((name) => !known.has(normalize(name))).map((name) => ({ companyCode: buildStaticCompanyCode('GENERAL', name), name, tel: '' }))]
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  }

  const options: InsuranceCompanyOption[] = []
  const seenCatalogNames = new Set<string>()

  const activeSites = insurerCatalog
    .filter((row) => row.isActive && row.category === siteCategory)
    .sort((a, b) => {
      const order = a.sortOrder - b.sortOrder
      if (order !== 0) return order
      return a.name.localeCompare(b.name, 'ko')
    })

  for (const site of activeSites) {
    const exact = resolveCatalogSiteDirectoryBinding(directory, category, site.name)
    const aliases = directory.filter((entry) =>
      canonicalInsuranceCategoryForFilter(entry.category, entry.name ?? '') === canonicalInsuranceCategoryForFilter(category) &&
      pickerIdentity(category, entry.name) === pickerIdentity(category, site.name),
    )
    const binding = exact.companyId == null && exact.ambiguousDirectoryMatches === 0 && aliases.length === 1
      ? resolveCatalogSiteDirectoryBinding(directory, category, aliases[0].name)
      : exact
    const nameKey = pickerIdentity(category, binding.companyName)
    if (seenCatalogNames.has(nameKey)) continue
    seenCatalogNames.add(nameKey)
    options.push({
      companyCode: binding.companyCode,
      name: binding.companyName,
      tel: binding.customerCenter,
    })
  }

  const filterKey = canonicalInsuranceCategoryForFilter(category)
  if (filterKey) {
    for (const entry of directory) {
      if (canonicalInsuranceCategoryForFilter(entry.category, entry.name ?? '') !== filterKey) {
        continue
      }
      const nameKey = pickerIdentity(category, entry.name)
      if (seenCatalogNames.has(nameKey)) continue
      seenCatalogNames.add(nameKey)
      options.push({
        companyCode: entry.companyCode,
        name: entry.name,
        tel: entry.customerCenter?.trim() || '',
      })
    }
  }

  return options.sort((a, b) => a.name.localeCompare(b.name, 'ko'))
}

export function applyPickerCompanySelection(
  draft: ContactCompanyCardDraft,
  companyCode: string,
  options: InsuranceCompanyOption[],
  directory: CompanyDirectoryEntry[],
): ContactCompanyCardDraft {
  const code = companyCode.trim()
  const option = options.find((row) => row.companyCode === code)
  if (!option) {
    return { ...draft, companyCode: code, companyName: '', companyId: null }
  }

  const binding = resolveCatalogSiteDirectoryBinding(directory, draft.category, option.name)
  let companyId: number | null = null
  if (binding.companyId != null && isPersistedDirectoryCompanyCode(binding.companyCode)) {
    companyId = binding.companyId
  }

  return {
    ...draft,
    companyCode: binding.companyCode,
    companyName: binding.companyName,
    customerCenter: binding.customerCenter || option.tel || '',
    companyId,
  }
}

export function filterInsurerCatalogForCategory(
  insurerCatalog: InsurerSite[],
  category: InsuranceCategory,
): InsurerSite[] {
  const siteCategory = insuranceCategoryToInsurerSite(category)
  if (!siteCategory) return []
  return insurerCatalog.filter((row) => row.isActive && row.category === siteCategory)
}

export { insurerSiteCategoryToInsurance }
