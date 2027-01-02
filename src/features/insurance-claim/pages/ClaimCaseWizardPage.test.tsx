// @vitest-environment jsdom
/* eslint-disable no-restricted-syntax -- 테스트 목 mock 버튼 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClaimCase, listClaimCompaniesAvailability } from '../api/claimCasesApi'
import ClaimCaseWizardPage from './ClaimCaseWizardPage'

const createClaimCaseMock = vi.fn()
const patchClaimCaseMock = vi.fn()
const putClaimCaseCompaniesMock = vi.fn()
const uploadAttachmentsMock = vi.fn()
const generateDocsMock = vi.fn()
const postSignatureMock = vi.fn()
const getStatusMock = vi.fn()

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ token: 'tok', user: { id: '1' } }),
}))

vi.mock('../../../navigation/draftDepartureGuard', () => ({
  useDraftDepartureGuard: () => {},
}))

vi.mock('../../../components/dialog', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../components/dialog')>()
  return {
    ...mod,
    useConfirmDialog: () => ({ confirmDialog: null, confirm: vi.fn() }),
  }
})

vi.mock('../components/ClaimPageShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

let wizardInfoStepProps: {
  commonData?: { guardianConfirmedAsContractor?: boolean }
  onPickCustomerForRole?: (role: string, id: number) => void
} | null = null

vi.mock('./steps/ClaimCaseInfoStep', async (importOriginal) => {
  const React = await import('react')
  const actual = await importOriginal<typeof import('./steps/ClaimCaseInfoStep')>()
  return {
    default: (props: React.ComponentProps<typeof actual.default>) => {
      if ((globalThis as { __CLAIM_WIZARD_REAL_INFO_STEP__?: boolean }).__CLAIM_WIZARD_REAL_INFO_STEP__) {
        return React.createElement(actual.default, props)
      }
      wizardInfoStepProps = props
      return React.createElement(
        'div',
        { 'data-testid': 'info-step' },
        React.createElement('button', {
          type: 'button',
          'data-testid': 'pick-insured-customer',
          onClick: () => props.onPickCustomerForRole('insured', 99),
        }),
      )
    },
  }
})

vi.mock('./steps/ClaimCaseReviewStep', () => ({
  default: ({
    onGenerateDocuments,
    generateDisabled,
  }: {
    onGenerateDocuments?: () => Promise<void>
    generateDisabled?: boolean
  }) => (
    <button type="button" disabled={generateDisabled} onClick={() => void onGenerateDocuments?.()}>
      PDF 생성
    </button>
  ),
}))

vi.mock('./steps/ClaimCaseAttachmentsStep', () => ({
  default: ({
    pendingFiles,
    onPendingFilesChange,
  }: {
    pendingFiles: File[]
    onPendingFilesChange: (files: File[]) => void
  }) => (
    <div data-testid="attachments-step">
      <button
        type="button"
        data-testid="add-pending-file"
        onClick={() => onPendingFilesChange([...pendingFiles, new File(['x'], 'scan.pdf', { type: 'application/pdf' })])}
      >
        첨부 추가
      </button>
    </div>
  ),
}))

vi.mock('./steps/ClaimCaseSignatureStep', async () => {
  const React = await import('react')
  const actual = await vi.importActual<typeof import('./steps/ClaimCaseSignatureStep')>('./steps/ClaimCaseSignatureStep')
  return {
    ...actual,
    default: React.forwardRef(function SignatureStub(
      props: { disabled?: boolean; onPendingChange?: (pending: boolean) => void },
      ref: React.Ref<{ save: (id?: number) => Promise<void> }>,
    ) {
      React.useImperativeHandle(ref, () => ({
        save: async (id?: number) => postSignatureMock(id),
      }))
      return (
        <div data-disabled={props.disabled ? 'true' : 'false'} data-testid="signature-step">
          <button type="button" data-testid="mark-signature-pending" onClick={() => props.onPendingChange?.(true)}>
            서명 대기
          </button>
        </div>
      )
    }),
  }
})

vi.mock('../../insurer-sites/api/insurerSitesApi', () => ({
  fetchActiveInsurerSites: vi.fn().mockResolvedValue({ items: [] }),
}))

vi.mock('../api/claimRequestsApi', () => ({
  listClaimCompanyFormFields: vi.fn().mockResolvedValue([]),
}))

vi.mock('../../customers/api/customersApi', () => ({
  getCustomerById: vi.fn().mockResolvedValue({ id: 42, name: '홍길동', phone: '010', birthDate: '1990.01.01' }),
}))

vi.mock('../api/claimCasesApi', () => ({
  getNewClaimDraft: vi.fn().mockResolvedValue({
    commonData: {
      insured: { name: '홍길동', ssn: '9001011', phone: '010', address: '', job: '' },
      contractorMode: 'same',
      contractor: { name: '', ssn: '', phone: '' },
      beneficiaryMode: 'insured',
      beneficiary: { name: '', ssn: '', phone: '' },
      claimData: {},
      paymentData: { accountType: 'auto_debit' },
    },
  }),
  listClaimCompaniesAvailability: vi.fn().mockResolvedValue({
    companies: [{ id: 1, companyName: 'KB손보', companyType: 'non_life', faxNumber: '', logo: null, ready: true, reason: '' }],
  }),
  createClaimCase: (...args: unknown[]) => createClaimCaseMock(...args),
  patchClaimCase: (...args: unknown[]) => patchClaimCaseMock(...args),
  putClaimCaseCompanies: (...args: unknown[]) => putClaimCaseCompaniesMock(...args),
  uploadClaimCaseAttachments: (...args: unknown[]) => uploadAttachmentsMock(...args),
  generateClaimCaseDocuments: (...args: unknown[]) => generateDocsMock(...args),
  getClaimCase: vi.fn(),
  getClaimCaseSignatureStatus: (...args: unknown[]) => getStatusMock(...args),
}))

function renderNewCase() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(
      <MemoryRouter initialEntries={['/insurance-claim/cases/new?customerId=42']}>
        <Routes>
          <Route path="/insurance-claim/cases/:caseId" element={<ClaimCaseWizardPage />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  return { container, root }
}

describe('ClaimCaseWizardPage (unsaved draft flows)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    createClaimCaseMock.mockReset()
    patchClaimCaseMock.mockReset()
    putClaimCaseCompaniesMock.mockReset()
    uploadAttachmentsMock.mockReset()
    generateDocsMock.mockReset()
    postSignatureMock.mockReset()
    getStatusMock.mockResolvedValue({ requests: [] })
    createClaimCaseMock.mockResolvedValue({
      case: { id: 99, commonData: {}, requests: [], attachments: [], editable: true },
    })
    patchClaimCaseMock.mockResolvedValue({
      case: {
        id: 99,
        commonData: {},
        requests: [{ id: 10, insuranceCompanyId: 1, companyName: 'KB손보', companyType: 'non_life' }],
        attachments: [],
        editable: true,
      },
    })
    putClaimCaseCompaniesMock.mockResolvedValue({
      case: {
        id: 99,
        commonData: {},
        requests: [{ id: 10, insuranceCompanyId: 1, companyName: 'KB손보', companyType: 'non_life' }],
        attachments: [],
        editable: true,
      },
    })
    uploadAttachmentsMock.mockResolvedValue({ case: { id: 99, attachments: [{ id: 1 }], requests: [] } })
    generateDocsMock.mockResolvedValue({
      case: {
        id: 99,
        commonData: {},
        requests: [{ id: 10, insuranceCompanyId: 1, generated: true }],
        attachments: [],
        editable: true,
      },
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('keeps signature step enabled on new unsaved case', async () => {
    const { container, root } = renderNewCase()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const signature = container.querySelector('[data-testid="signature-step"]')
    expect(signature?.getAttribute('data-disabled')).not.toBe('true')
    expect(container.textContent).not.toContain('청구서·동의서 열람')
    act(() => root.unmount())
  })

  it('runs create → patch → companies → generate when PDF is requested', async () => {
    const { container, root } = renderNewCase()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const toggle = container.querySelector('.claim-company-option--multi')
    expect(toggle).toBeTruthy()
    await act(async () => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const pdfButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent === 'PDF 생성')
    expect(pdfButton?.disabled).toBe(false)
    await act(async () => {
      pdfButton!.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(createClaimCaseMock).toHaveBeenCalled()
    expect(patchClaimCaseMock).toHaveBeenCalled()
    expect(putClaimCaseCompaniesMock).toHaveBeenCalled()
    expect(generateDocsMock).toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('uploads pending attachments during ensure persist on PDF generate', async () => {
    const { container, root } = renderNewCase()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="add-pending-file"]')!.click()
    })
    const toggle = container.querySelector('.claim-company-option--multi')
    await act(async () => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const pdfButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent === 'PDF 생성')!
    await act(async () => {
      pdfButton.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(uploadAttachmentsMock).toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('uploads signature after persist when pending and PDF is generated', async () => {
    const { container, root } = renderNewCase()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="mark-signature-pending"]')!.click()
    })
    const toggle = container.querySelector('.claim-company-option--multi')
    await act(async () => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const pdfButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent === 'PDF 생성')!
    await act(async () => {
      pdfButton.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(postSignatureMock).toHaveBeenCalledWith(99)
    act(() => root.unmount())
  })

  it('includes signature upload in save footer when signature is pending', async () => {
    const { container, root } = renderNewCase()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const toggle = container.querySelector('.claim-company-option--multi')
    await act(async () => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="mark-signature-pending"]')!.click()
    })
    const saveButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent === '저장')!
    await act(async () => {
      saveButton.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(createClaimCaseMock).toHaveBeenCalled()
    expect(postSignatureMock).toHaveBeenCalledWith(99)
    act(() => root.unmount())
  })
})

describe('ClaimCaseWizardPage insured customer pick', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    wizardInfoStepProps = null
    vi.mocked(getClaimCase).mockResolvedValue({
      case: {
        id: 7,
        gaId: 1,
        customerId: 42,
        createdBy: null,
        entryType: 'new',
        sourceCaseId: null,
        sourceRequestId: null,
        customerClaimRequestId: null,
        status: 'draft',
        editable: true,
        commonData: {
          insured: { name: '아이', ssn: '150101-3234567', phone: '', address: '', job: '' },
          contractorMode: 'different',
          contractor: { name: '어머니', ssn: '800101-1234567', phone: '010', address: '', job: '' },
          beneficiaryMode: 'insured',
          beneficiary: { name: '', ssn: '', phone: '' },
          guardianMode: 'contractor',
          guardianConfirmedAsContractor: true,
          claimData: { claimType: 'disease' },
          paymentData: { accountType: 'auto_debit' },
        },
        attachments: [],
        createdAt: '',
        updatedAt: '',
        appSubmittedAt: null,
        requests: [],
      },
    })
    vi.mocked(listClaimCompaniesAvailability).mockResolvedValue({ companies: [] })
    getStatusMock.mockResolvedValue({ requests: [] })
  })

  it('clears guardianConfirmedAsContractor when insured customer changes', async () => {
    const { getCustomerById } = await import('../../customers/api/customersApi')
    vi.mocked(getCustomerById).mockResolvedValue({
      id: 99,
      name: '다른아이',
      ssn: '160101-3234567',
      phone: '010',
      address: '',
      job: '',
      birthDate: '2016.01.01',
    })

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/insurance-claim/cases/7']}>
          <Routes>
            <Route path="/insurance-claim/cases/:caseId" element={<ClaimCaseWizardPage />} />
          </Routes>
        </MemoryRouter>,
      )
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(wizardInfoStepProps?.commonData?.guardianConfirmedAsContractor).toBe(true)
    const pick = container.querySelector('[data-testid="pick-insured-customer"]') as HTMLButtonElement
    await act(async () => {
      pick.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(wizardInfoStepProps?.commonData?.guardianConfirmedAsContractor).toBe(false)
    act(() => root.unmount())
  })
})

describe('ClaimCaseWizardPage (existing case notify defaults)', () => {
  beforeEach(() => {
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true,
      __CLAIM_WIZARD_REAL_INFO_STEP__: true,
    })
    patchClaimCaseMock.mockReset()
    getStatusMock.mockResolvedValue({ requests: [] })
  })

  afterEach(() => {
    ;(globalThis as { __CLAIM_WIZARD_REAL_INFO_STEP__?: boolean }).__CLAIM_WIZARD_REAL_INFO_STEP__ = false
  })

  it('does not patch commonData on open when case is ready without notifyChannels', async () => {
    const { listClaimCompanyFormFields } = await import('../api/claimRequestsApi')
    vi.mocked(listClaimCompanyFormFields).mockResolvedValue([
      { fieldKey: 'claim_notify_channel_sms', label: 'SMS' },
    ] as Awaited<ReturnType<typeof listClaimCompanyFormFields>>)
    vi.mocked(getClaimCase).mockResolvedValue({
      case: {
        id: 7,
        gaId: 1,
        customerId: 42,
        createdBy: null,
        entryType: 'new',
        sourceCaseId: null,
        sourceRequestId: null,
        customerClaimRequestId: null,
        status: 'ready',
        editable: true,
        commonData: {
          insured: { name: '홍길동', ssn: '9001011', phone: '010', address: '', job: '' },
          contractorMode: 'same',
          contractor: { name: '', ssn: '', phone: '' },
          beneficiaryMode: 'insured',
          beneficiary: { name: '', ssn: '', phone: '' },
          claimData: { claimType: 'disease' },
          paymentData: { accountType: 'auto_debit' },
        },
        attachments: [],
        createdAt: '',
        updatedAt: '',
        appSubmittedAt: null,
        requests: [
          {
            id: 10,
            insuranceCompanyId: 1,
            companyName: 'KB손보',
            companyType: 'non_life',
            status: 'ready',
            faxStatus: 'none',
            downloadCount: 0,
            generated: true,
            companyOverrides: {},
          },
        ],
      },
    })
    vi.mocked(listClaimCompaniesAvailability).mockResolvedValue({
      companies: [
        { id: 1, companyName: 'KB손보', companyType: 'non_life', faxNumber: '', logo: null, ready: true, reason: '' },
      ],
    })

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/insurance-claim/cases/7']}>
          <Routes>
            <Route path="/insurance-claim/cases/:caseId" element={<ClaimCaseWizardPage />} />
          </Routes>
        </MemoryRouter>,
      )
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(patchClaimCaseMock).not.toHaveBeenCalled()
    act(() => root.unmount())
  })
})