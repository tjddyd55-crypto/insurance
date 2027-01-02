// @vitest-environment jsdom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseSignatureStep, { type ClaimCaseSignatureHandle } from './ClaimCaseSignatureStep'

const { getStatusMock, postSignatureMock, fetchImageMock } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  postSignatureMock: vi.fn(),
  fetchImageMock: vi.fn(),
}))

vi.mock('../../api/claimCasesApi', () => ({
  getClaimCaseSignatureStatus: (...args: unknown[]) => getStatusMock(...args),
  createClaimCaseSignLink: vi.fn(),
  postClaimCaseInPersonSignature: postSignatureMock,
  fetchClaimCaseSignatureImageBlob: (...args: unknown[]) => fetchImageMock(...args),
}))

const padPropsRef = vi.hoisted(() => ({ current: [] as Array<{ restoredImageUrl?: string | null }> }))
const markSavedMock = vi.hoisted(() => vi.fn())

vi.mock('../../../consent/components/SignaturePad', async () => {
  const React = await import('react')
  return {
    SignaturePad: React.forwardRef(function MockPad(
      props: { onDirtyChange?: (dirty: boolean) => void; restoredImageUrl?: string | null },
      ref: React.Ref<{
        clear: () => void
        isEmpty: () => boolean
        exportPng: () => Promise<Blob>
        markSaved: () => void
      }>,
    ) {
      padPropsRef.current.push(props)
      React.useImperativeHandle(ref, () => ({
        clear: vi.fn(),
        isEmpty: () => false,
        exportPng: async () => new Blob(),
        markSaved: markSavedMock,
      }))
      return (
        <div
          role="button"
          data-testid="signature-pad"
          data-restored={props.restoredImageUrl ?? ''}
          onClick={() => props.onDirtyChange?.(true)}
        />
      )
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
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:restored-signature'),
      revokeObjectURL: vi.fn(),
    })
    padPropsRef.current = []
    markSavedMock.mockReset()
    getStatusMock.mockReset()
    fetchImageMock.mockReset()
    fetchImageMock.mockResolvedValue(new Blob())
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
    vi.unstubAllGlobals()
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
    const pad = container.querySelector<HTMLElement>('[data-testid="signature-pad"]')!
    expect(container.querySelectorAll('[data-testid="signature-pad"]')).toHaveLength(1)
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    await act(async () => pad.click())
    expect(postSignatureMock).not.toHaveBeenCalled()
    expect(
      [...container.querySelectorAll<HTMLButtonElement>('button')].some(
        (button) => button.textContent === '청구서·동의서 열람',
      ),
    ).toBe(false)
    await act(async () => signature.current!.save())
    expect(markSavedMock).toHaveBeenCalled()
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

  it('uploads after person.key changes from draft JSON to server personKey', async () => {
    const record = minimalCase()
    record.commonData.insured.name = '홍길동'
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const signature = createRef<ClaimCaseSignatureHandle>()
    await act(async () =>
      root.render(
        <ClaimCaseSignatureStep
          ref={signature}
          token="tok"
          caseId={null}
          caseRecord={record}
          commonData={record.commonData}
        />,
      ),
    )
    await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="signature-pad"]')!.click())
    await act(async () =>
      root.render(
        <ClaimCaseSignatureStep
          ref={signature}
          token="tok"
          caseId={1}
          caseRecord={record}
          commonData={record.commonData}
        />,
      ),
    )
    postSignatureMock.mockClear()
    await act(async () => signature.current!.save(1))
    expect(postSignatureMock).toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('복원된 서명만 있는 상태에서 저장하면 재업로드하지 않는다', async () => {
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
              personName: 'A',
              personKey: 'person1',
              state: 'signed',
              method: 'in_person',
            },
          ],
        },
      ],
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const signature = createRef<ClaimCaseSignatureHandle>()
    await act(async () =>
      root.render(
        <ClaimCaseSignatureStep ref={signature} token="tok" caseId={1} caseRecord={minimalCase()} />,
      ),
    )
    await act(async () => {
      await Promise.resolve()
    })
    postSignatureMock.mockClear()
    await act(async () => signature.current!.save())
    expect(postSignatureMock).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('복원된 서명 URL을 패드에 전달하고 재작성 시 제거한다', async () => {
    const blobUrl = 'blob:restored-signature'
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
              personName: 'A',
              personKey: 'person1',
              state: 'signed',
              method: 'in_person',
            },
          ],
        },
      ],
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () =>
      root.render(<ClaimCaseSignatureStep token="tok" caseId={1} caseRecord={minimalCase()} />),
    )
    await act(async () => {
      await Promise.resolve()
    })
    const pad = container.querySelector<HTMLElement>('[data-testid="signature-pad"]')!
    expect(pad.dataset.restored).toBe(blobUrl)
    const rewrite = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '재작성')!
    await act(async () => rewrite.click())
    expect(container.querySelector<HTMLButtonElement>('[data-testid="signature-pad"]')!.dataset.restored).toBe('')
    act(() => root.unmount())
  })

  it('disabled 상태에서도 법정대리인 등 추가 서명자 패드를 표시한다', async () => {
    getStatusMock.mockResolvedValue({
      requests: [
        {
          requestId: 100,
          documentRevision: 'v1',
          documentsReady: true,
          locked: true,
          requiredSigners: [
            {
              role: 'legal_guardian',
              label: '법정대리인',
              personName: '보호자',
              personKey: 'guardian1',
              state: 'signed',
              method: 'in_person',
            },
          ],
        },
      ],
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () =>
      root.render(
        <ClaimCaseSignatureStep token="tok" caseId={1} caseRecord={minimalCase()} disabled />,
      ),
    )
    expect(container.textContent).toContain('법정대리인')
    expect(container.querySelectorAll('[data-testid="signature-pad"]').length).toBeGreaterThan(0)
    act(() => root.unmount())
  })

  it('omits separate guardian pad when unifiedWithRole is contractor and passes unified consent on save', async () => {
    const record = minimalCase()
    record.commonData = {
      ...record.commonData,
      contractorMode: 'different',
      contractor: { name: '어머니', ssn: '800101-1234567', phone: '010', address: '', job: '' },
      guardianMode: 'contractor',
      guardianConfirmedAsContractor: true,
    }
    getStatusMock.mockResolvedValue({
      requests: [
        {
          requestId: 100,
          documentRevision: 'v1',
          documentsReady: true,
          requiredSigners: [
            {
              role: 'contractor',
              label: '계약자',
              personName: '어머니',
              personKey: 'contractor1',
              state: 'missing',
              method: null,
            },
            {
              role: 'guardian',
              label: '법정대리인',
              personName: '어머니',
              personKey: 'contractor1',
              state: 'missing',
              method: null,
              unifiedWithRole: 'contractor',
            },
          ],
        },
      ],
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const signature = createRef<ClaimCaseSignatureHandle>()
    await act(async () =>
      root.render(
        <ClaimCaseSignatureStep ref={signature} token="tok" caseId={1} caseRecord={record} commonData={record.commonData} />,
      ),
    )
    expect(container.textContent).toContain('계약자·법정대리인')
    expect(container.querySelectorAll('[data-testid="signature-pad"]').length).toBe(2)
    const contractorArticle = [...container.querySelectorAll('.claim-person-signature')].find((el) =>
      el.textContent?.includes('계약자·법정대리인'),
    )!
    await act(async () =>
      contractorArticle.querySelector<HTMLElement>('[data-testid="signature-pad"]')!.click(),
    )
    postSignatureMock.mockClear()
    getStatusMock.mockResolvedValue({
      requests: [
        {
          requestId: 100,
          documentRevision: 'v1',
          documentsReady: true,
          requiredSigners: [
            {
              role: 'contractor',
              label: '계약자',
              personName: '어머니',
              personKey: 'contractor1',
              state: 'missing',
              method: null,
            },
            {
              role: 'guardian',
              label: '법정대리인',
              personName: '어머니',
              personKey: 'contractor1',
              state: 'missing',
              method: null,
              unifiedWithRole: 'contractor',
            },
          ],
        },
      ],
    })
    await act(async () => signature.current!.save(1))
    expect(postSignatureMock).toHaveBeenCalled()
    const opts = postSignatureMock.mock.calls[0]?.[5] as { unifiedGuardianConsent?: boolean } | undefined
    expect(opts?.unifiedGuardianConsent).toBe(true)
    act(() => root.unmount())
  })

  it('keeps signature pad active before case is saved', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () =>
      root.render(
        <ClaimCaseSignatureStep
          token="tok"
          caseId={null}
          caseRecord={minimalCase()}
          disabled={false}
        />,
      ),
    )
  const padHost = container.querySelector('.claim-person-signature [aria-disabled]')
  expect(padHost?.getAttribute('aria-disabled')).not.toBe('true')
    act(() => root.unmount())
  })
})
