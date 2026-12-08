// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord } from '../../api/claimCasesApi'
import ClaimCaseAttachmentsStep from './ClaimCaseAttachmentsStep'

const useMediaQueryMock = vi.fn()

vi.mock('../../../../hooks/useMediaQuery', () => ({
  useMediaQuery: (query: string) => useMediaQueryMock(query),
}))

vi.mock('../../api/claimCasesApi', () => ({
  fetchClaimCaseAttachmentBlob: vi.fn(),
  importClaimCaseAppAttachments: vi.fn(),
  patchClaimCaseAttachments: vi.fn(),
  uploadClaimCaseAttachments: vi.fn().mockResolvedValue({
    case: { attachments: [] },
    duplicates: [],
  }),
}))

vi.mock('../../components/ClaimAttachmentPdfThumbnails', () => ({
  default: () => <div data-testid="pdf-thumb" />,
}))

vi.mock('../../components/ClaimAuthBlobImage', () => ({
  default: () => <div data-testid="auth-image" />,
}))

vi.mock('../../components/ClaimDocumentViewer', () => ({
  default: () => null,
}))

vi.mock('../../components/ClaimCaseAppFilesImportModal', () => ({
  default: () => null,
}))

vi.mock('../../../../components/dialog', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../../components/dialog')>()
  return {
    ...mod,
    useConfirmDialog: () => ({
      confirm: vi.fn().mockResolvedValue(false),
      confirmDialog: null,
    }),
  }
})

function minimalCase(customerId: number | null = 42): ClaimCaseRecord {
  return {
    id: 1,
    gaId: 1,
    customerId,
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

function renderStep(isNarrow: boolean) {
  useMediaQueryMock.mockReturnValue(isNarrow)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(
      <ClaimCaseAttachmentsStep
        token="tok"
        caseId={1}
        caseRecord={minimalCase()}
        onCaseUpdated={vi.fn()}
        onBack={vi.fn()}
        onNext={vi.fn()}
      />,
    )
  })
  return { container, root }
}

function buttonLabels(container: HTMLElement): string[] {
  return [...container.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '')
}

describe('ClaimCaseAttachmentsStep (t955 R2)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    useMediaQueryMock.mockReset()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('on PC viewport shows FileUploader dropzone and customer import button without attach menu', () => {
    const { container, root } = renderStep(false)
    expect(useMediaQueryMock).toHaveBeenCalledWith('(max-width: 899px)')
    expect(container.querySelector('.file-uploader')).toBeTruthy()
    expect(container.textContent).toContain('고객 첨부자료 불러오기')
    expect(buttonLabels(container)).not.toContain('첨부하기')
    expect(container.textContent).not.toContain('PC 파일 선택')
    act(() => root.unmount())
  })

  it('on mobile viewport shows attach menu without PC file pick option', () => {
    const { container, root } = renderStep(true)
    expect(buttonLabels(container)).toContain('첨부하기')
    expect(container.textContent).not.toContain('PC 파일 선택')
    expect(container.querySelector('.file-uploader')).toBeFalsy()
    act(() => root.unmount())
  })
})