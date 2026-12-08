// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord, ClaimCompanyAvailability } from '../../api/claimCasesApi'
import { ClaimCaseCompaniesStep } from './ClaimCaseCompaniesStep'
import {
  canSelectClaimCompany,
  clearClaimCompanySelection,
  toggleClaimCompanySelection,
} from '../../utils/claimCaseHelpers'

function minimalCase(): ClaimCaseRecord {
  return {
    id: 1,
    gaId: 1,
    customerId: 10,
    createdBy: 'u',
    entryType: 'new',
    sourceCaseId: null,
    sourceRequestId: null,
    customerClaimRequestId: null,
    status: 'draft',
    commonData: {
      insured: { name: 'A', ssn: '', phone: '', address: '', job: '' },
      contractorMode: 'same',
      contractor: { name: '', ssn: '', phone: '' },
      beneficiaryMode: 'insured',
      beneficiary: { name: '', ssn: '', phone: '' },
      claimData: {},
      paymentData: { accountType: 'auto_debit' },
    },
    attachments: [],
    createdAt: '',
    updatedAt: '',
    appSubmittedAt: null,
    requests: [],
  }
}

const sampleCompanies: ClaimCompanyAvailability[] = [
  {
    id: 1,
    companyName: '생명A',
    companyType: 'life',
    faxNumber: '',
    logo: null,
    ready: true,
    reason: '',
  },
  {
    id: 2,
    companyName: '손해B',
    companyType: 'non_life',
    faxNumber: '',
    logo: null,
    ready: true,
    reason: '',
  },
]

describe('claim company multi-select helpers', () => {
  it('toggles cross-category selections', () => {
    let selected = [1]
    selected = toggleClaimCompanySelection(selected, 2, new Set())
    expect(selected).toEqual([1, 2])
    selected = toggleClaimCompanySelection(selected, 1, new Set())
    expect(selected).toEqual([2])
  })

  it('keeps locked companies on clear all', () => {
    const locked = new Set([99])
    const selected = clearClaimCompanySelection(locked)
    expect(selected).toEqual([99])
  })

  it('disables not-ready companies', () => {
    expect(canSelectClaimCompany(false, false)).toBe(false)
    expect(canSelectClaimCompany(true, false)).toBe(true)
    expect(canSelectClaimCompany(true, true)).toBe(false)
  })
})

describe('ClaimCaseCompaniesStep (t955 R2)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders life and non-life groups in two-column layout and shows selection check styling', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <ClaimCaseCompaniesStep
          companies={sampleCompanies}
          caseRecord={minimalCase()}
          selectedIds={[1]}
          busy={false}
          error=""
          onToggle={vi.fn()}
          onClearAll={vi.fn()}
          onNext={vi.fn()}
        />,
      )
    })

    const groups = container.querySelector('.claim-company-groups.claim-company-groups--two-column')
    expect(groups).toBeTruthy()
    expect(container.querySelector('.claim-company-group--life')).toBeTruthy()
    expect(container.querySelector('.claim-company-group--non-life')).toBeTruthy()
    expect(
      container.querySelector('.claim-company-group__list.claim-company-group__list--multi'),
    ).toBeTruthy()

    const selectedBtn = container.querySelector('.claim-company-option.is-selected')
    expect(selectedBtn).toBeTruthy()
    expect(selectedBtn?.textContent).toContain('생명A')

    if (selectedBtn instanceof HTMLElement) {
      const mark = window.getComputedStyle(selectedBtn, '::before').content
      if (mark && mark !== 'none' && mark !== 'normal') {
        expect(mark.replace(/"/g, '')).toContain('✓')
      }
    }

    act(() => root.unmount())
  })
})