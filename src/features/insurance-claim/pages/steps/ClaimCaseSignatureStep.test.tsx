// @vitest-environment jsdom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseSignatureStep, { type ClaimCaseSignatureHandle } from './ClaimCaseSignatureStep'

const { getStatusMock, unsignedPreviewFetcherMock, postSignatureMock } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  postSignatureMock: vi.fn(),
  unsignedPreviewFetcherMock: vi.fn<(token: string, caseId: number, requestId: number, kind: string) => () => Promise<Blob>>(
    () => async () => new Blob(),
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

vi.mock('../../../consent/components/SignaturePad', async () => {
  const React = await import('react')
  return {
    SignaturePad: React.forwardRef(function MockPad(props: { onDirtyChange?: (dirty: boolean) => void }, ref: React.Ref<{ clear: () => void; isEmpty: () => boolean; exportPng: () => Promise<Blob> }>) {
      React.useImperativeHandle(ref, () => ({
        clear: vi.fn(),
        isEmpty: () => false,
        exportPng: async () => new Blob(),
      }))
      return <button data-testid="signature-pad" onClick={() => props.onDirtyChange?.(true)} />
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

  it('uses one inline pad for two companies and uploads both only on page save', async () => {
    const original = await getStatusMock()
    getStatusMock.mockResolvedValue({ requests: [...original.requests, { ...original.requests[0], requestId: 101, documentRevision: 'v2' }] })
    postSignatureMock.mockClear()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const signature = createRef<ClaimCaseSignatureHandle>()
    await act(async () => root.render(
      <ClaimCaseSignatureStep ref={signature} token="tok" caseId={1} caseRecord={minimalCase()} />,
    ))
    const pad = container.querySelector<HTMLButtonElement>('[data-testid="signature-pad"]')!
    expect(container.querySelectorAll('[data-testid="signature-pad"]')).toHaveLength(1)
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    await act(async () => pad.click())
    expect(postSignatureMock).not.toHaveBeenCalled()
    const review = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === '청구서·동의서 열람')!
    await act(async () => review.click())
    expect(unsignedPreviewFetcherMock).toHaveBeenCalledWith('tok', 1, 100, 'consent')
    await act(async () => signature.current!.save())
    expect(postSignatureMock.mock.calls.map(call => [call[2], call[5]])).toEqual([
      [100, { documentRevision: 'v1', personKey: 'person1', consentConfirmed: true }],
      [101, { documentRevision: 'v2', personKey: 'person1', consentConfirmed: true }],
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
