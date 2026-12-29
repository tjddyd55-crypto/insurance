// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseReviewStep from './ClaimCaseReviewStep'

vi.mock('../../components/ClaimDocumentViewer', () => ({
  default: () => null,
}))

vi.mock('../../components/FaxPanelReviewParts', () => ({
  FaxPanelReviewProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  ClaimReviewFaxStatusBadge: () => null,
  ClaimReviewFaxSendButton: () => null,
}))

const mockLayoutCheck = vi.fn().mockResolvedValue({ ok: true, problems: [] })

vi.mock('../../api/claimCasesApi', () => ({
  generateClaimCaseDocuments: vi.fn(),
  fetchClaimCaseLayoutCheck: (...args: unknown[]) => mockLayoutCheck(...args),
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
    mockLayoutCheck.mockReset()
    mockLayoutCheck.mockResolvedValue({ ok: true, problems: [] })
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
    const actions = container.querySelector('.claim-case-review__doc-actions')
    expect(actions?.textContent).toContain('미리보기')
    expect(actions?.textContent).toContain('다운로드')
    expect(actions?.textContent).toContain('공유')
    expect(container.querySelector('.claim-case-review__meta-chips')).toBeTruthy()
    expect(container.querySelector('.claim-case-review__meta-chip')?.textContent).toContain('청구서')
    act(() => root.unmount())
  })

  it('shows layout warning and disables generate when layout-check reports problems', async () => {
    mockLayoutCheck.mockResolvedValue({
      ok: false,
      problems: [
        {
          fieldLabel: '사고장소',
          maxChars: 12,
          currentChars: 40,
          message: '테스트손해 청구서의 "사고장소" 칸에는 약 12자까지 들어갑니다(현재 40자).',
        },
      ],
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => {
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
    await act(async () => {
      await Promise.resolve()
    })
    expect(container.textContent).toContain('12자까지')
    const generateBtn = Array.from(container.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('PDF 생성'),
    )
    expect(generateBtn?.disabled).toBe(true)
    act(() => root.unmount())
  })

  it.each(['pc', 'mobile'] as const)(
    'renders review feature nodes inside insurance-claim-page--%s ancestor',
    (platform) => {
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      act(() => {
        root.render(
          <MemoryRouter>
            <main className={`page insurance-claim-page insurance-claim-page--${platform}`}>
              <ClaimCaseReviewStep
                token="tok"
                caseId={1}
                caseRecord={minimalCase(true)}
                onCaseUpdated={vi.fn()}
                onGoInfo={vi.fn()}
                onGoSignature={vi.fn()}
                onGoAttachments={vi.fn()}
              />
            </main>
          </MemoryRouter>,
        )
      })
      const pageRoot = container.querySelector(`.insurance-claim-page--${platform}`)
      expect(pageRoot).toBeTruthy()
      expect(pageRoot?.querySelector('.claim-case-review__meta-chips')).toBeTruthy()
      expect(pageRoot?.querySelector('.claim-case-review__doc-actions')).toBeTruthy()
      act(() => root.unmount())
    },
  )
})
