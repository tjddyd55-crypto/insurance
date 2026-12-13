// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseReviewStep from './ClaimCaseReviewStep'

vi.mock('../../components/ClaimDocumentViewer', () => ({
  default: () => null,
}))

vi.mock('../../components/ClaimCaseFaxSection', () => ({
  default: () => null,
}))

vi.mock('../../api/claimCasesApi', () => ({
  generateClaimCaseDocuments: vi.fn(),
}))

function minimalCase(generated = false): ClaimCaseRecord {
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
    requests: [
      {
        id: 100,
        insuranceCompanyId: 5,
        companyName: '테스트손해',
        companyType: 'non_life',
        status: 'draft',
        faxStatus: 'none',
        downloadCount: 0,
        generated,
        generatedDocumentMetadata: generated ? {
          documents: [
            { kind: 'claim', pageCount: 1 },
            { kind: 'consent', pageCount: 2 },
            { kind: 'full', pageCount: 4, fileName: '테스트손해_청구서_A_20261213.pdf' },
          ],
        } : undefined,
        companyOverrides: {},
      },
    ],
  }
}

describe('ClaimCaseReviewStep (t964)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows PDF status label 생성 전 before generation', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <MemoryRouter>
          <ClaimCaseReviewStep
            token="tok"
            caseId={1}
            caseRecord={minimalCase(false)}
            onCaseUpdated={vi.fn()}
            onGoInfo={vi.fn()}
            onGoSignature={vi.fn()}
            onGoAttachments={vi.fn()}
          />
        </MemoryRouter>,
      )
    })
    expect(container.textContent).toContain('생성 전')
    act(() => root.unmount())
  })

  it('shows 생성 완료 when request is generated', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <MemoryRouter>
          <ClaimCaseReviewStep
            token="tok"
            caseId={1}
            caseRecord={minimalCase(true)}
            onCaseUpdated={vi.fn()}
            onGoInfo={vi.fn()}
            onGoSignature={vi.fn()}
            onGoAttachments={vi.fn()}
          />
        </MemoryRouter>,
      )
    })
    expect(container.textContent).toContain('생성 완료')
    expect(container.querySelector('.claim-case-review__doc-actions')?.textContent?.trim()).toBe('미리보기다운로드공유')
    act(() => root.unmount())
  })
})