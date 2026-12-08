// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseSignatureStep from './ClaimCaseSignatureStep'

const { getStatusMock, unsignedPreviewFetcherMock } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  unsignedPreviewFetcherMock: vi.fn(
    (_token: string, _caseId: number, _requestId: number, _kind: string) => async () => new Blob(),
  ),
}))

vi.mock('../../api/claimCasesApi', () => ({
  getClaimCaseSignatureStatus: (...args: unknown[]) => getStatusMock(...args),
  createClaimCaseSignLink: vi.fn(),
  postClaimCaseInPersonSignature: vi.fn(),
  buildClaimCaseUnsignedPreviewFetcher: unsignedPreviewFetcherMock,
}))

vi.mock('../../components/ClaimDocumentViewer', () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <div data-testid="claim-doc-viewer" className="claim-doc-viewer" /> : null,
}))

vi.mock('../../../consent/components/SignaturePad', () => {
  const React = require('react')
  return {
    SignaturePad: React.forwardRef(function MockPad(_props: unknown, ref: React.Ref<{ clear: () => void; isEmpty: () => boolean; exportPng: () => Promise<Blob> }>) {
      React.useImperativeHandle(ref, () => ({
        clear: vi.fn(),
        isEmpty: () => false,
        exportPng: async () => new Blob(),
      }))
      return <div data-testid="signature-pad" className="claim-signature-modal__pad" />
    }),
  }
})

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
    requests: [
      {
        id: 100,
        insuranceCompanyId: 5,
        companyName: '테스트손해',
        companyType: 'non_life',
        status: 'draft',
        faxStatus: 'none',
        downloadCount: 0,
        generated: false,
        companyOverrides: {},
      },
    ],
  }
}

describe('ClaimCaseSignatureStep in-person modal (t955 R2)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    getStatusMock.mockReset()
    unsignedPreviewFetcherMock.mockClear()
    getStatusMock.mockResolvedValue({
      requests: [
        {
          requestId: 100,
          requiredSigners: [
            {
              role: 'insured',
              label: '피보험자',
              personName: '홍길동',
              state: 'missing',
              method: null,
            },
          ],
        },
      ],
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('opens unsigned PDF viewer from step and sign modal without ack checkbox', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <ClaimCaseSignatureStep
          token="tok"
          caseId={1}
          caseRecord={minimalCase()}
          onBack={vi.fn()}
          onNext={vi.fn()}
        />,
      )
    })

    await act(async () => {
      await Promise.resolve()
    })

    const previewButtons = [...container.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === '청구서·동의서 확인',
    )
    expect(previewButtons.length).toBe(1)

    await act(async () => {
      previewButtons[0]!.click()
    })

    expect(document.body.querySelector('[data-testid="claim-doc-viewer"]')).toBeTruthy()
    expect(unsignedPreviewFetcherMock).toHaveBeenCalledWith('tok', 1, 100, 'claim')
    expect(unsignedPreviewFetcherMock).toHaveBeenCalledWith('tok', 1, 100, 'consent')

    const signBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === '서명하기')
    expect(signBtn).toBeTruthy()

    await act(async () => {
      signBtn!.click()
    })

    const modal = document.body.querySelector('.claim-signature-modal')
    expect(modal).toBeTruthy()
    expect(modal?.querySelector('.claim-signature-modal__ack')).toBeNull()
    expect(modal?.textContent?.includes('개인정보 수집·이용 및 제3자 제공 동의')).toBe(false)
    expect([...modal!.querySelectorAll('button')].some((b) => b.textContent?.trim() === '재작성')).toBe(true)
    expect([...modal!.querySelectorAll('button')].some((b) => b.textContent?.trim() === '취소')).toBe(true)
    expect([...modal!.querySelectorAll('button')].some((b) => b.textContent?.trim() === '서명 완료')).toBe(true)

    const modalPreviewBtn = [...modal!.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === '청구서·동의서 확인',
    )
    expect(modalPreviewBtn).toBeTruthy()

    await act(async () => {
      modalPreviewBtn!.click()
    })
    expect(document.body.querySelector('[data-testid="claim-doc-viewer"]')).toBeTruthy()
    expect(document.body.querySelector('.claim-signature-modal')).toBeTruthy()

    act(() => root.unmount())
  })
})