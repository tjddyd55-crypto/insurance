// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseSignatureStep from './ClaimCaseSignatureStep'

const { getStatusMock, unsignedPreviewFetcherMock, postSignatureMock } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  postSignatureMock: vi.fn(),
  unsignedPreviewFetcherMock: vi.fn(
    (_token: string, _caseId: number, _requestId: number, _kind: string) => async () => new Blob(),
  ),
}))

vi.mock('../../api/claimCasesApi', () => ({
  getClaimCaseSignatureStatus: (...args: unknown[]) => getStatusMock(...args),
  createClaimCaseSignLink: vi.fn(),
  postClaimCaseInPersonSignature: postSignatureMock,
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

describe('ClaimCaseSignatureStep person-based signing', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    getStatusMock.mockReset()
    unsignedPreviewFetcherMock.mockClear()
    getStatusMock.mockResolvedValue({
      requests: [
        {
          requestId: 100,
          documentRevision: 'v1',
          documentsReady: true,
          requiredSigners: [
            {
              role: 'insured',
              label: '피보험자',
              personName: '홍길동',
              personKey: 'person1',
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

  it('uses one inline pad for two companies and saves only confirmed documents with their own revision', async () => {
    const original = await getStatusMock()
    getStatusMock.mockResolvedValue({ requests: [
      ...original.requests,
      { ...original.requests[0], requestId: 101, documentRevision: 'v2' },
    ] })
    postSignatureMock.mockClear()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => root.render(
      <ClaimCaseSignatureStep token="tok" caseId={1} caseRecord={minimalCase()} />,
    ))
    expect(container.querySelectorAll('[data-testid="signature-pad"]')).toHaveLength(1)
    expect(container.querySelector('.claim-signature-modal')).toBeNull()
    const preview = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('테스트손해 문서 보기'))
    await act(async () => preview!.click())
    expect(document.body.querySelector('[data-testid="claim-doc-viewer"]')).toBeTruthy()
    expect(unsignedPreviewFetcherMock).toHaveBeenCalledWith('tok', 1, 100, 'claim')
    expect(unsignedPreviewFetcherMock).toHaveBeenCalledWith('tok', 1, 100, 'consent')
    const complete = [...container.querySelectorAll('button')].find(button => button.textContent === '서명 완료')!
    expect(complete.disabled).toBe(true)
    const checks = [...container.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
    await act(async () => checks[0]!.click())
    expect(complete.disabled).toBe(true)
    await act(async () => checks[1]!.click())
    await act(async () => complete.click())
    expect(postSignatureMock.mock.calls.map(call => [call[2], call[5]])).toEqual([
      [100, { documentRevision: 'v1', personKey: 'person1' }],
      [101, { documentRevision: 'v2', personKey: 'person1' }],
    ])
    act(() => root.unmount())
  })

  it('adds distinct contractor and beneficiary pads immediately and aliases a shared beneficiary', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const record = minimalCase()
    const render = async (contractorMode: 'same' | 'different', beneficiaryMode: 'custom' | 'contractor') => {
      await act(async () => root.render(
        <ClaimCaseSignatureStep token="tok" caseId={null} caseRecord={record}
          commonData={{ ...record.commonData, contractorMode, beneficiaryMode }} />,
      ))
      return container.querySelectorAll('[data-testid="signature-pad"]').length
    }
    expect(await render('same', 'custom')).toBe(2)
    expect(await render('different', 'custom')).toBe(3)
    expect(await render('different', 'contractor')).toBe(2)
    expect(await render('same', 'contractor')).toBe(1)
    act(() => root.unmount())
  })
})
