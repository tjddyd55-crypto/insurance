// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import ClaimRequestHistoryPage from './ClaimRequestHistoryPage'
import type { ClaimRequestDraft } from '../api/claimRequestsApi'

const listClaimRequests = vi.fn()
const reclaimClaimCase = vi.fn()
const reclaimLegacyRequestAsCase = vi.fn()

vi.mock('../api/claimRequestsApi', () => ({
  listClaimRequests: (...args: unknown[]) => listClaimRequests(...args),
  downloadClaimBundle: vi.fn(),
  deleteClaimRequest: vi.fn(),
}))

vi.mock('../api/claimCasesApi', () => ({
  deleteClaimCase: vi.fn(),
  reclaimClaimCase: (...args: unknown[]) => reclaimClaimCase(...args),
  reclaimLegacyRequestAsCase: (...args: unknown[]) => reclaimLegacyRequestAsCase(...args),
}))

vi.mock('../../../lib/apiClient', () => ({
  apiRequest: vi.fn(async (path: string) => {
    if (path === '/api/insurance-claim/drafts-without-companies') {
      return { drafts: [] }
    }
    throw new Error(`unexpected path ${path}`)
  }),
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
    reclaimClaimCase.mockReset()
    reclaimLegacyRequestAsCase.mockReset()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('상태별 배지와 주 작업 버튼 라벨을 표시한다', async () => {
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
          id: 3,
          caseId: 30,
          status: 'fax_ready',
          faxStatus: 'sending',
          updatedAt: '2026-01-03T00:00:00Z',
        }),
        requestRow({
          id: 4,
          caseId: 40,
          status: 'fax_ready',
          faxStatus: 'failed',
          updatedAt: '2026-01-04T00:00:00Z',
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
    expect(text).toContain('팩스 전송중')
    expect(text).toContain('팩스 전송실패')
    expect(text).toContain('팩스 전송완료')
    expect(text).toContain('이어서 작성')
    expect(text).toContain('팩스 전송')
    expect(text).toContain('상태 확인')
    expect(container.querySelectorAll('a[href="/insurance-claim/cases/50/detail"]').length).toBeGreaterThan(0)
    expect(text).not.toContain('다시 청구하기')

    act(() => {
      root.unmount()
    })
  })

  it('재전송 링크는 detail 로 가고 reclaim API 를 호출하지 않는다', async () => {
    listClaimRequests.mockResolvedValue({
      requests: [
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

    const resendLink = container.querySelector('a[href="/insurance-claim/cases/50/detail"]')
    expect(resendLink?.textContent).toContain('재전송')
    expect(reclaimClaimCase).not.toHaveBeenCalled()
    expect(reclaimLegacyRequestAsCase).not.toHaveBeenCalled()

    act(() => {
      root.unmount()
    })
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
