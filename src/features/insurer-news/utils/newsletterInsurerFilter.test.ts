import { describe, expect, it } from 'vitest'
import type { CompanyDirectoryEntry } from '../../company-registry/domain/types'
import type { NewsletterItem } from '../types'
import {
  applyNewsletterListFilters,
  clearSelectedCompanyCodes,
  countSelectedInCategory,
  filterNewslettersByInsurerCodes,
  insurerFilterDropdownLabel,
  normalizeCompanyNameForMatch,
  partitionDirectoryByLifeNonLife,
  removeSelectedCompanyCode,
  toggleSelectedCompanyCode,
} from './newsletterInsurerFilter'

function directoryRow(partial: Partial<CompanyDirectoryEntry> & Pick<CompanyDirectoryEntry, 'companyCode' | 'name' | 'category'>): CompanyDirectoryEntry {
  return {
    id: 1,
    customerCenter: '',
    systemPhone: '',
    incallNumber: '',
    visitInfo: '',
    contacts: [],
    general: null,
    ...partial,
  }
}

function newsletter(partial: Partial<NewsletterItem> & Pick<NewsletterItem, 'id'>): NewsletterItem {
  return {
    gaCode: 'GA',
    insurerCode: 'INS001',
    insurerName: '한화생명',
    insurerSlug: 'hanwha',
    title: partial.id,
    summary: '',
    heroImageUrl: null,
    publishedAt: '2026-01-01T00:00:00.000Z',
    status: 'PUBLISHED',
    hasImages: false,
    hasPdf: false,
    hasTextBody: true,
    sourceKind: 'INSURER',
    ...partial,
  }
}

describe('newsletterInsurerFilter utils', () => {
  it('partitions master directory into life and non-life, excluding GENERAL', () => {
    const rows = partitionDirectoryByLifeNonLife([
      directoryRow({ companyCode: 'L1', name: '한화생명', category: 'LIFE' }),
      directoryRow({ companyCode: 'N1', name: 'KB손해보험', category: 'NON_LIFE' }),
      directoryRow({ companyCode: 'G1', name: 'DB손해보험', category: 'GENERAL' }),
    ])
    expect(rows.life.map((r) => r.companyCode)).toEqual(['L1'])
    expect(rows.nonLife.map((r) => r.companyCode)).toEqual(['N1'])
  })

  it('supports multi-select and cross life/non-life selection', () => {
    let selected = clearSelectedCompanyCodes()
    selected = toggleSelectedCompanyCode(selected, 'L1')
    selected = toggleSelectedCompanyCode(selected, 'N1')
    expect(selected.size).toBe(2)
    expect(countSelectedInCategory(selected, [{ companyCode: 'L1', name: '한화생명' }])).toBe(1)
  })

  it('removes a single company and resets all', () => {
    let selected = toggleSelectedCompanyCode(clearSelectedCompanyCodes(), 'L1')
    selected = toggleSelectedCompanyCode(selected, 'N1')
    selected = removeSelectedCompanyCode(selected, 'L1')
    expect([...selected]).toEqual(['N1'])
    expect(clearSelectedCompanyCodes().size).toBe(0)
  })

  it('matches items by insurerCode and normalized insurerName fallback', () => {
    const codeToName = new Map([['INS002', 'KB 손해 보험']])
    const selected = new Set(['INS002'])
    const items = [
      newsletter({ id: 'a', insurerCode: 'INS002', insurerName: '다른 이름' }),
      newsletter({ id: 'b', insurerCode: '', insurerName: 'KB손해보험' }),
      newsletter({ id: 'c', insurerCode: 'OTHER', insurerName: '메리츠' }),
    ]
    const filtered = filterNewslettersByInsurerCodes(items, selected, codeToName)
    expect(filtered.map((row) => row.id)).toEqual(['a', 'b'])
    expect(normalizeCompanyNameForMatch('KB 손해 보험')).toBe('kb손해보험')
  })

  it('combines insurer filter with search query (AND)', () => {
    const items = [
      newsletter({ id: '1', insurerCode: 'L1', insurerName: '한화생명', title: 'alpha' }),
      newsletter({ id: '2', insurerCode: 'L1', insurerName: '한화생명', title: 'beta' }),
      newsletter({ id: '3', insurerCode: 'N1', insurerName: 'KB손해보험', title: 'alpha' }),
    ]
    const selected = new Set(['L1'])
    const codeToName = new Map([['L1', '한화생명']])
    const result = applyNewsletterListFilters(items, {
      selectedInsurerCodes: selected,
      codeToName,
      searchQuery: 'alpha',
      formatTimestamp: () => '',
    })
    expect(result.map((row) => row.id)).toEqual(['1'])
  })

  it('formats dropdown label with selected count', () => {
    expect(insurerFilterDropdownLabel('생명보험', 0)).toBe('생명보험 ▼')
    expect(insurerFilterDropdownLabel('생명보험', 2)).toBe('생명보험 2 ▼')
  })
})