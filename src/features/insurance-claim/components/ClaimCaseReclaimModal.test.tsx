// @vitest-environment jsdom
import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseRecord } from '../api/claimCasesApi'
import ClaimCaseReclaimModal from './ClaimCaseReclaimModal'

const { reclaimMock, resendMock, navigateMock } = vi.hoisted(() => ({
  reclaimMock: vi.fn(),
  resendMock: vi.fn(),
  navigateMock: vi.fn(),
}))

vi.mock('../api/claimCasesApi', () => ({
  reclaimClaimCase: (...args: unknown[]) => reclaimMock(...args),
  reclaimLegacyRequestAsCase: (...args: unknown[]) => reclaimMock(...args),
  postClaimCaseResendSame: (...args: unknown[]) => resendMock(...args),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
  }
})

function sampleCase(overrides: Partial<ClaimCaseRecord> = {}): ClaimCaseRecord {
  return {
    id: 3,
    gaId: 1,
    customerId: 2,
    createdBy: 'u',
    entryType: 'new',
    sourceCaseId: null,
    sourceRequestId: null,
    customerClaimRequestId: null,
    status: 'generated',
    commonData: {} as never,
    attachments: [],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    appSubmittedAt: null,
    requests: [
      {
        id: 11,
        insuranceCompanyId: 1,
        companyName: 'A손해',
        companyType: 'non_life',
        status: 'generated',
        faxStatus: 'sent',
        downloadCount: 1,
        generated: true,
        companyOverrides: {},
      },
    ],
    ...overrides,
  }
}

describe('ClaimCaseReclaimModal', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    reclaimMock.mockReset()
    resendMock.mockReset()
    navigateMock.mockReset()
    reclaimMock.mockResolvedValue({ case: { id: 99 }, previousCompanyIds: [1] })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  async function renderModal(props: Partial<ComponentProps<typeof ClaimCaseReclaimModal>> = {}) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () =>
      root.render(
        <MemoryRouter>
          <ClaimCaseReclaimModal
            open
            onClose={() => {}}
            token="tok"
            source={sampleCase()}
            variant="pc"
            {...props}
          />
        </MemoryRouter>,
      ),
    )
    return { container, root }
  }

  it('applies insurance-claim-page pc modifier on root', async () => {
    const { container, root } = await renderModal({ variant: 'pc' })
    expect(container.querySelector('.insurance-claim-page.insurance-claim-page--pc')).toBeTruthy()
    act(() => root.unmount())
  })

  it('applies insurance-claim-page mobile modifier on root', async () => {
    const { container, root } = await renderModal({ variant: 'mobile' })
    expect(container.querySelector('.insurance-claim-page.insurance-claim-page--mobile')).toBeTruthy()
    act(() => root.unmount())
  })

  it('navigates to new case on reclaim and blocks duplicate clicks while busy', async () => {
    const { container, root } = await renderModal()
    let resolve!: (value: unknown) => void
    reclaimMock.mockImplementation(
      () =>
        new Promise((res) => {
          resolve = res
        }),
    )
    const primary = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('새 청구로 이어 작성'),
    )!
    await act(async () => {
      primary.click()
      primary.click()
    })
    expect(reclaimMock).toHaveBeenCalledTimes(1)
    await act(async () => {
      resolve({ case: { id: 77 }, previousCompanyIds: [1] })
    })
    expect(navigateMock).toHaveBeenCalledWith('/insurance-claim/cases/77', {
      state: { previousCompanyIds: [1] },
    })
    act(() => root.unmount())
  })

  it('does not mention legacy fax-only wording', async () => {
    const { container, root } = await renderModal()
    expect(container.textContent).not.toMatch(/팩스 전송/)
    act(() => root.unmount())
  })

  it('hides resend-same section for legacy reclaim', async () => {
    const { container, root } = await renderModal({ isLegacy: true })
    expect(container.textContent).not.toContain('동일 PDF 재사용')
    act(() => root.unmount())
  })

  it('shows resend-same for non-legacy generated requests', async () => {
    const { container, root } = await renderModal({ isLegacy: false })
    expect(container.textContent).toContain('동일 PDF 재사용')
    act(() => root.unmount())
  })
})