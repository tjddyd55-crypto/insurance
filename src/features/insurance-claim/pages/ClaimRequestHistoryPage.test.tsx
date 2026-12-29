// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import ClaimRequestHistoryPage from './ClaimRequestHistoryPage'
import type { ClaimRequestDraft } from '../api/claimRequestsApi'

const listClaimRequests = vi.fn()
const getClaimCase = vi.fn()

vi.mock('../api/claimRequestsApi', () => ({
  listClaimRequests: (...args: unknown[]) => listClaimRequests(...args),
  downloadClaimBundle: vi.fn(),
  deleteClaimRequest: vi.fn(),
}))

vi.mock('../api/claimCasesApi', () => ({
  deleteClaimCase: vi.fn(),
  getClaimCase: (...args: unknown[]) => getClaimCase(...args),
  reclaimClaimCase: vi.fn(),
  reclaimLegacyRequestAsCase: vi.fn(),
}))

vi.mock('../components/ClaimCaseReclaimModal', () => ({
  default: function MockReclaimModal(props: { open: boolean }) {
    return props.open ? <div data-testid="reclaim-modal">재청구 모달</div> : null
  },
}))

const apiRequestMock = vi.fn<(path: string) => Promise<{ drafts: unknown[] }>>(async (path) => {
  if (path === '/api/insurance-claim/drafts-without-companies') {
    return { drafts: [] }
  }
  throw new Error(`unexpected path ${path}`)
})

vi.mock('../../../lib/apiClient', () => ({
  apiRequest: (path: string) => apiRequestMock(path),
}))

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ token: 'test-token' }),
}))

vi.mock('../components/ClaimPageShell', () => ({
  default: function MockClaimPageShell(props: { children?: React.ReactNode }) {
    return <div>{props.children}</div>
  },
}))

function renderPage() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => {
    root.render(
      <MemoryRouter>
        <ClaimRequestHistoryPage />
      </MemoryRouter>,
    )
  })
  return { container, root }
}

function requestRow(partial: Partial<ClaimRequestDraft> & Pick<ClaimRequestDraft, 'id'>): ClaimRequestDraft {
  return {
    id: partial.id,
    customerId: partial.customerId ?? 1,
    customerName: partial.customerName ?? '고객',
    insuranceCompanyId: partial.insuranceCompanyId ?? 1,
    insuranceCompanyName: partial.insuranceCompanyName ?? '보험사',
    status: partial.status ?? 'draft',
    faxStatus: partial.faxStatus ?? 'not_ready',
    caseEditable: partial.caseEditable,
    insuredSnapshot: partial.insuredSnapshot ?? { name: '고객' },
    contractorSnapshot: null,
    contractorSameAsInsured: true,
    claimData: partial.claimData ?? {},
    paymentData: {},
    signatureData: {},
    selectedCustomerAttachmentIds: [],
    additionalAttachmentMetadata: [],
    sourceClaimRequestId: null,
    canDelete: partial.canDelete ?? true,
    caseId: partial.caseId,
    createdAt: partial.createdAt ?? '2026-01-01T00:00:00Z',
    updatedAt: partial.updatedAt ?? '2026-01-01T00:00:00Z',
  }
}

describe('ClaimRequestHistoryPage', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    listClaimRequests.mockReset()
    getClaimCase.mockReset()
    apiRequestMock.mockReset()
    apiRequestMock.mockImplementation(async (path: string) => {
      if (path === '/api/insurance-claim/drafts-without-companies') {
        return { drafts: [] }
      }
      throw new Error(`unexpected path ${path}`)
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('상태별 배지를 표시하고 작성중만 이어서 작성을 둔다', async () => {
    listClaimRequests.mockResolvedValue({
      requests: [
        requestRow({ id: 1, caseId: 10, status: 'draft', faxStatus: 'not_ready' }),
        requestRow({
          id: 2,
          caseId: 20,
          status: 'generated',
          faxStatus: 'not_ready',
          updatedAt: '2026-01-02T00:00:00Z',
        }),
        requestRow({
          id: 5,
          caseId: 50,
          status: 'fax_sent',
          faxStatus: 'sent',
          updatedAt: '2026-01-05T00:00:00Z',
        }),
      ],
    })

    const { container, root } = renderPage()
    await act(async () => {
      await Promise.resolve()
    })

    const text = container.textContent ?? ''
    expect(text).toContain('작성중')
    expect(text).toContain('작성완료')
    expect(text).toContain('팩스 전송완료')
    expect(text).toContain('이어서 작성')
    expect([...container.querySelectorAll('a')].some((a) => a.textContent?.trim() === '팩스 전송')).toBe(
      false,
    )
    expect([...container.querySelectorAll('a')].some((a) => a.textContent?.trim() === '재전송')).toBe(false)
    expect(text).not.toContain('상세')
    expect(text).not.toContain('고객 청구 관리')
    expect(text).toContain('재청구')

    act(() => {
      root.unmount()
    })
  })

  it('고객명은 고객 청구 관리 링크로 이동한다', async () => {
    listClaimRequests.mockResolvedValue({
      requests: [
        requestRow({
          id: 2,
          caseId: 20,
          customerId: 42,
          customerName: '김상순',
          status: 'generated',
        }),
      ],
    })

    const { container, root } = renderPage()
    await act(async () => {
      await Promise.resolve()
    })

    const link = container.querySelector('a.insurance-claim-history__customer-link')
    expect(link?.getAttribute('href')).toBe('/insurance-claim/customers/42')
    expect(link?.textContent).toContain('김상순')

    act(() => {
      root.unmount()
    })
  })

  it('재청구 클릭 시 케이스 상세를 불러 모달을 연다', async () => {
    listClaimRequests.mockResolvedValue({
      requests: [
        requestRow({
          id: 5,
          caseId: 50,
          status: 'fax_sent',
          faxStatus: 'sent',
        }),
      ],
    })
    getClaimCase.mockResolvedValue({ case: { id: 50, requests: [] } })

    const { container, root } = renderPage()
    await act(async () => {
      await Promise.resolve()
    })

    const reclaimButton = [...container.querySelectorAll('button')].find((btn) =>
      btn.textContent?.includes('재청구'),
    )
    expect(reclaimButton).toBeTruthy()
    await act(async () => {
      reclaimButton!.click()
      await Promise.resolve()
    })

    expect(getClaimCase).toHaveBeenCalledWith('test-token', 50)
    expect(container.querySelector('[data-testid="reclaim-modal"]')).toBeTruthy()

    act(() => {
      root.unmount()
    })
  })

  it('보험회사 미선택 초안도 고객명 링크로 청구 관리에 연결한다', async () => {
    listClaimRequests.mockResolvedValue({ requests: [] })
    apiRequestMock.mockImplementation(async (path: string) => {
      if (path === '/api/insurance-claim/drafts-without-companies') {
        return {
          drafts: [
            {
              id: 901,
              customerId: 55,
              customerName: '초안고객',
              status: 'draft',
              createdAt: '2026-01-02T00:00:00Z',
              updatedAt: '2026-01-02T00:00:00Z',
              claimType: 'disease',
              summary: '요약',
              attachmentCount: 0,
              canDelete: true,
            },
          ],
        }
      }
      throw new Error(`unexpected path ${path}`)
    })

    const { container, root } = renderPage()
    await act(async () => {
      await Promise.resolve()
    })

    const link = container.querySelector('a.insurance-claim-history__customer-link')
    expect(link?.getAttribute('href')).toBe('/insurance-claim/customers/55')
    expect(link?.textContent).toContain('초안고객')

    act(() => root.unmount())
  })

  it('caseId 없는 레거시 draft 는 caseEditable=false 여도 작성중으로 표시한다', async () => {
    listClaimRequests.mockResolvedValue({
      requests: [
        requestRow({
          id: 99,
          caseId: undefined,
          status: 'draft',
          faxStatus: 'not_ready',
          caseEditable: false,
        }),
      ],
    })

    const { container, root } = renderPage()
    await act(async () => {
      await Promise.resolve()
    })

    const text = container.textContent ?? ''
    expect(text).toContain('작성중')
    expect(text).not.toMatch(/작성완료/)

    act(() => {
      root.unmount()
    })
  })

  it('같은 caseId 의 보험사를 한 행으로 합친다', async () => {
    listClaimRequests.mockResolvedValue({
      requests: [
        requestRow({
          id: 6,
          caseId: 60,
          customerName: '다보험',
          insuranceCompanyName: 'KB손보',
          status: 'fax_sent',
          faxStatus: 'sent',
          updatedAt: '2026-01-06T00:00:00Z',
        }),
        requestRow({
          id: 7,
          caseId: 60,
          customerName: '다보험',
          insuranceCompanyName: '삼성화재',
          status: 'fax_sent',
          faxStatus: 'sent',
          updatedAt: '2026-01-06T00:00:00Z',
        }),
      ],
    })

    const { container, root } = renderPage()
    await act(async () => {
      await Promise.resolve()
    })

    const tableText = container.querySelector('table')?.textContent ?? ''
    expect(tableText).toMatch(/KB손보 · 삼성화재|삼성화재 · KB손보/)
    expect((tableText.match(/다보험/g) ?? []).length).toBe(1)

    act(() => {
      root.unmount()
    })
  })
})