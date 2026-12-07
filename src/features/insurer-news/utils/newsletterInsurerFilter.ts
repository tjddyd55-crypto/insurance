import { canonicalInsuranceCategoryForFilter } from '../../company-registry/domain/categoryUtils'
import type { CompanyDirectoryEntry } from '../../company-registry/domain/types'
import type { NewsletterItem } from '../types'

export type NewsletterInsurerFilterCompany = {
  companyCode: string
  name: string
}

export function normalizeCompanyNameForMatch(name: string | undefined | null): string {
  return String(name ?? '')
    .trim()
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase()
}

export function partitionDirectoryByLifeNonLife(entries: CompanyDirectoryEntry[]): {
  life: NewsletterInsurerFilterCompany[]
  nonLife: NewsletterInsurerFilterCompany[]
} {
  const life: NewsletterInsurerFilterCompany[] = []
  const nonLife: NewsletterInsurerFilterCompany[] = []
  for (const row of entries) {
    const category = canonicalInsuranceCategoryForFilter(row.category, row.name)
    if (category !== 'LIFE' && category !== 'NON_LIFE') {
      continue
    }
    const companyCode = String(row.companyCode ?? '').trim()
    const name = String(row.name ?? '').trim()
    if (!companyCode || !name) {
      continue
    }
    const item = { companyCode, name }
    if (category === 'LIFE') {
      life.push(item)
    } else {
      nonLife.push(item)
    }
  }
  const byName = (a: NewsletterInsurerFilterCompany, b: NewsletterInsurerFilterCompany) =>
    a.name.localeCompare(b.name, 'ko')
  life.sort(byName)
  nonLife.sort(byName)
  return { life, nonLife }
}

export function buildCompanyCodeNameMap(
  companies: Iterable<NewsletterInsurerFilterCompany>,
): Map<string, string> {
  const map = new Map<string, string>()
  for (const row of companies) {
    map.set(normalizeInsurerCompanyCode(row.companyCode), row.name)
  }
  return map
}

export function normalizeInsurerCompanyCode(code: string | undefined | null): string {
  return String(code ?? '')
    .trim()
    .normalize('NFKC')
    .toUpperCase()
}

export function toggleSelectedCompanyCode(selected: ReadonlySet<string>, companyCode: string): Set<string> {
  const key = normalizeInsurerCompanyCode(companyCode)
  if (!key) {
    return new Set(selected)
  }
  const next = new Set(selected)
  if (next.has(key)) {
    next.delete(key)
  } else {
    next.add(key)
  }
  return next
}

export function removeSelectedCompanyCode(selected: ReadonlySet<string>, companyCode: string): Set<string> {
  const key = normalizeInsurerCompanyCode(companyCode)
  if (!key || !selected.has(key)) {
    return new Set(selected)
  }
  const next = new Set(selected)
  next.delete(key)
  return next
}

export function clearSelectedCompanyCodes(): Set<string> {
  return new Set()
}

export function countSelectedInCategory(
  selected: ReadonlySet<string>,
  companies: NewsletterInsurerFilterCompany[],
): number {
  let count = 0
  for (const row of companies) {
    if (selected.has(normalizeInsurerCompanyCode(row.companyCode))) {
      count += 1
    }
  }
  return count
}

export function newsletterMatchesInsurerFilter(
  item: NewsletterItem,
  selectedCodes: ReadonlySet<string>,
  codeToName: ReadonlyMap<string, string>,
): boolean {
  if (selectedCodes.size === 0) {
    return true
  }
  const itemCode = normalizeInsurerCompanyCode(item.insurerCode)
  if (itemCode && selectedCodes.has(itemCode)) {
    return true
  }
  const itemNameNorm = normalizeCompanyNameForMatch(item.insurerName)
  if (!itemNameNorm) {
    return false
  }
  for (const code of selectedCodes) {
    const masterName = codeToName.get(code)
    if (masterName && normalizeCompanyNameForMatch(masterName) === itemNameNorm) {
      return true
    }
  }
  return false
}

export function filterNewslettersByInsurerCodes(
  items: NewsletterItem[],
  selectedCodes: ReadonlySet<string>,
  codeToName: ReadonlyMap<string, string>,
): NewsletterItem[] {
  if (selectedCodes.size === 0) {
    return items
  }
  return items.filter((item) => newsletterMatchesInsurerFilter(item, selectedCodes, codeToName))
}

export function filterNewslettersBySearchQuery(
  items: NewsletterItem[],
  searchQuery: string,
  formatTimestamp: (publishedAt: string) => string,
): NewsletterItem[] {
  const q = searchQuery.trim().toLowerCase()
  if (!q) {
    return items
  }
  return items.filter((item) => {
    const haystack = [
      item.insurerName,
      item.boardLabel,
      item.title,
      item.summary,
      item.publishedAt,
      formatTimestamp(item.publishedAt),
    ]
      .map((value) => String(value ?? '').toLowerCase())
      .join('\n')
    return haystack.includes(q)
  })
}

export function applyNewsletterListFilters(
  items: NewsletterItem[],
  options: {
    selectedInsurerCodes: ReadonlySet<string>
    codeToName: ReadonlyMap<string, string>
    searchQuery: string
    formatTimestamp: (publishedAt: string) => string
  },
): NewsletterItem[] {
  const afterInsurer = filterNewslettersByInsurerCodes(items, options.selectedInsurerCodes, options.codeToName)
  return filterNewslettersBySearchQuery(afterInsurer, options.searchQuery, options.formatTimestamp)
}

export function insurerFilterDropdownLabel(baseLabel: string, selectedCount: number): string {
  if (selectedCount <= 0) {
    return `${baseLabel} ▼`
  }
  return `${baseLabel} ${selectedCount} ▼`
}