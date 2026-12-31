// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom'

import ConsultationLeadsPage from './ConsultationLeadsPage'
import type { AdvisorConsultationLead } from '../api/advisorConsultationLeadsApi'

const fetchAdvisorConsultationLeads = vi.fn()
const fetchAdvisorConsultationLead = vi.fn()
const patchAdvisorConsultationLead = vi.fn()
const deleteAdvisorConsultationLead = vi.fn()

vi.mock('../api/advisorConsultationLeadsApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/advisorConsultationLeadsApi')>()
  return {
    ...actual,
    fetchAdvisorConsultationLeads: (...args: unknown[]) => fetchAdvisorConsultationLeads(...args),
    fetchAdvisorConsultationLead: (...args: unknown[]) => fetchAdvisorConsultationLead(...args),
    patchAdvisorConsultationLead: (...args: unknown[]) => patchAdvisorConsultationLead(...args),
    deleteAdvisorConsultationLead: (...args: unknown[]) => deleteAdvisorConsultationLead(...args),
  }
})

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ token: 'test-token' }),
}))

function lead(partial: Partial<AdvisorConsultationLead> & Pick<AdvisorConsultationLead, 'id'>): AdvisorConsultationLead {
  return {
    advisorUserId: 'adv-1',
    visitorName: partial.visitorName ?? '방문자',
    phoneNormalized: partial.phoneNormalized ?? '01012345678',
    phoneDisplay: partial.phoneDisplay ?? '010-1234-5678',
    message: partial.message ?? '문의합니다',
    contactChannel: partial.contactChannel ?? 'phone',
    privacyConsent: true,
    privacyConsentAt: '2026-01-01T00:00:00Z',
    privacyPolicyVersion: 'v1',
    status: partial.status ?? 'new',
    checkedAt: null,
    completedAt: null,
    createdAt: partial.createdAt ?? '2026-01-02T00:00:00Z',
    updatedAt: partial.updatedAt ?? '2026-01-02T00:00:00Z',
    ...partial,
  }
}

function renderPage(initialPath = '/consultation-leads') {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => {
    root.render(
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/consultation-leads" element={<ConsultationLeadsPage />} />
        </Routes>
      </MemoryRouter>,
    )
  })
  return { container, root }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
  })
}

function activeLeadCard(container: ParentNode) {
  return container.querySelector('.consultation-leads-card--active')
}

function detailVisitorName(container: ParentNode) {
  return container.querySelector('.consultation-leads-detail__title span')?.textContent ?? ''
}

async function waitForSelectedLead(container: ParentNode, visitorName: string) {
  const deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    if (
      activeLeadCard(container)?.textContent?.includes(visitorName) &&
      detailVisitorName(container) === visitorName
    ) {
      return
    }
    await flush()
  }
  throw new Error(`선택 lead 대기 시간 초과: ${visitorName}`)
}

async function historyPop(direction: 'back' | 'forward') {
  await act(async () => {
    await new Promise<void>((resolve) => {
      window.addEventListener(
        'popstate',
        () => {
          queueMicrotask(resolve)
        },
        { once: true },
      )
      if (direction === 'back') window.history.back()
      else window.history.forward()
    })
  })
  await flush()
}

describe('ConsultationLeadsPage', () => {
  let root: Root | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    fetchAdvisorConsultationLeads.mockResolvedValue({
      items: [
        lead({ id: 'lead-new', status: 'new' }),
        lead({ id: 'lead-old', visitorName: '레거시고객', status: 'completed' as unknown as AdvisorConsultationLead['status'] }),
      ],
      newCount: 1,
      counts: { all: 2, new: 1, checked: 1 },
    })
    fetchAdvisorConsultationLead.mockImplementation(async (_token: string, id: string) => ({
      item:
        id === 'lead-old'
          ? lead({ id, visitorName: '레거시고객', status: 'completed' as unknown as AdvisorConsultationLead['status'] })
          : lead({ id }),
    }))
    patchAdvisorConsultationLead.mockImplementation(async (_token: string, id: string, body: { status: string }) => ({
      item: lead({ id, status: body.status === 'completed' ? 'checked' : (body.status as 'new' | 'checked') }),
    }))
    deleteAdvisorConsultationLead.mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    root?.unmount()
    root = null
    document.body.innerHTML = ''
  })

  it('shows badges including legacy completed as 확인', async () => {
    const { container } = renderPage()
    await flush()
    expect(container.textContent).toContain('미확인')
    expect(container.textContent).toContain('확인')
    expect(container.textContent).not.toContain('완료')
  })

  it('toggles status between 확인 and 미확인으로 변경', async () => {
    const { container } = renderPage('/consultation-leads?lead=lead-new')
    await flush()

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '확인')
    expect(confirmBtn).toBeTruthy()
    await act(async () => {
      confirmBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(patchAdvisorConsultationLead).toHaveBeenCalledWith('test-token', 'lead-new', { status: 'checked' })

    await act(async () => {
      Array.from(container.querySelectorAll('button'))
        .find((b) => b.textContent === '미확인으로 변경')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(patchAdvisorConsultationLead).toHaveBeenLastCalledWith('test-token', 'lead-new', { status: 'new' })
  })

  it('filters list via status tabs', async () => {
    const { container } = renderPage()
    await flush()
    const newTab = Array.from(container.querySelectorAll('.consultation-leads-filters__btn')).find((b) =>
      b.textContent?.includes('미확인'),
    )
    await act(async () => {
      newTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(fetchAdvisorConsultationLeads).toHaveBeenLastCalledWith('test-token', 'new')
  })

  it('does not delete when confirm dialog is cancelled', async () => {
    const { container } = renderPage('/consultation-leads?lead=lead-new')
    await flush()
    const deleteBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '삭제')
    await act(async () => {
      deleteBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const cancelBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '취소')
    await act(async () => {
      cancelBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(deleteAdvisorConsultationLead).not.toHaveBeenCalled()
  })

  it('deletes on confirm', async () => {
    const { container } = renderPage('/consultation-leads?lead=lead-new')
    await flush()
    const deleteBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '삭제')
    await act(async () => {
      deleteBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const dialogButtons = Array.from(document.querySelectorAll('button')).filter((b) => b.textContent === '삭제')
    await act(async () => {
      dialogButtons[dialogButtons.length - 1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(deleteAdvisorConsultationLead).toHaveBeenCalledWith('test-token', 'lead-new')
  })

  it('shows delete failure and keeps detail', async () => {
    deleteAdvisorConsultationLead.mockRejectedValueOnce(new Error('fail'))
    const { container } = renderPage('/consultation-leads?lead=lead-new')
    await flush()
    const deleteBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '삭제')
    await act(async () => {
      deleteBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const dialogButtons = Array.from(document.querySelectorAll('button')).filter((b) => b.textContent === '삭제')
    await act(async () => {
      dialogButtons[dialogButtons.length - 1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(document.body.textContent).toContain('삭제에 실패했습니다.')
    expect(container.textContent).toContain('방문자')
  })

  it('hides previous detail while another lead is loading', async () => {
    let releaseLeadOld: () => void = () => {}
    const leadOldGate = new Promise<void>((resolve) => {
      releaseLeadOld = resolve
    })
    fetchAdvisorConsultationLead.mockImplementation(async (_token: string, id: string) => {
      if (id === 'lead-old') {
        await leadOldGate
        return {
          item: lead({ id, visitorName: '레거시고객', status: 'completed' as unknown as AdvisorConsultationLead['status'] }),
        }
      }
      return { item: lead({ id }) }
    })

    const { container } = renderPage('/consultation-leads?lead=lead-new')
    await flush()
    expect(container.textContent).toContain('방문자')

    const otherCard = Array.from(container.querySelectorAll('.consultation-leads-card')).find((el) =>
      el.textContent?.includes('레거시고객'),
    )
    await act(async () => {
      otherCard?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    expect(container.textContent).toContain('불러오는 중…')
    expect(container.querySelector('.consultation-leads-detail__title')).toBeNull()

    await act(async () => {
      releaseLeadOld()
      await flush()
    })
    expect(container.textContent).toContain('레거시고객')
  })

  it('keeps filter counts correct when toggling status on 미확인 filter', async () => {
    const leadId = 'lead-only-new'
    let leadStatus: 'new' | 'checked' = 'new'
    const buildListResponse = (filter: string) => {
      const allItems = [
        lead({ id: leadId, status: leadStatus }),
        lead({ id: 'lead-checked', visitorName: '확인됨', status: 'checked' }),
      ]
      const items =
        filter === 'new'
          ? allItems.filter((row) => row.status === 'new')
          : filter === 'checked'
            ? allItems.filter((row) => row.status === 'checked')
            : allItems
      const counts = {
        all: allItems.length,
        new: allItems.filter((row) => row.status === 'new').length,
        checked: allItems.filter((row) => row.status === 'checked').length,
      }
      return { items, newCount: counts.new, counts }
    }
    fetchAdvisorConsultationLeads.mockImplementation(async (_token: string, filter: string) =>
      buildListResponse(filter),
    )
    patchAdvisorConsultationLead.mockImplementation(async (_token: string, id: string, body: { status: string }) => {
      if (id === leadId) {
        leadStatus = body.status === 'checked' ? 'checked' : 'new'
      }
      return { item: lead({ id, status: leadStatus }) }
    })

    const { container } = renderPage()
    await flush()

    const newTab = Array.from(container.querySelectorAll('.consultation-leads-filters__btn')).find((b) =>
      b.textContent?.includes('미확인'),
    )
    await act(async () => {
      newTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    const card = Array.from(container.querySelectorAll('.consultation-leads-card'))[0]
    await act(async () => {
      card?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '확인')
    await act(async () => {
      confirmBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    const revertBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '미확인으로 변경')
    await act(async () => {
      revertBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    const newTabCountEl = Array.from(container.querySelectorAll('.consultation-leads-filters__btn')).find((b) =>
      b.textContent?.includes('미확인'),
    )?.querySelector('.consultation-leads-filters__count')
    expect(newTabCountEl?.textContent).toBe('1')
  })

  it('closes delete dialog on browser forward and does not delete another lead', async () => {
    window.history.replaceState(null, '', '/consultation-leads?lead=lead-new')
    window.history.pushState(null, '', '/consultation-leads?lead=lead-old')

    const container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <BrowserRouter>
          <Routes>
            <Route path="/consultation-leads" element={<ConsultationLeadsPage />} />
          </Routes>
        </BrowserRouter>,
      )
    })
    await flush()
    await waitForSelectedLead(container, '레거시고객')

    await historyPop('back')
    await waitForSelectedLead(container, '방문자')

    const deleteBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '삭제')
    await act(async () => {
      deleteBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(document.body.textContent).toContain('상담 신청 삭제')
    expect(detailVisitorName(container)).toBe('방문자')

    await historyPop('forward')
    await waitForSelectedLead(container, '레거시고객')

    expect(document.body.textContent).not.toContain('상담 신청 삭제')
    expect(detailVisitorName(container)).toBe('레거시고객')
    expect(deleteAdvisorConsultationLead).not.toHaveBeenCalled()
  })

  it('keeps prior status when patch fails', async () => {
    patchAdvisorConsultationLead.mockRejectedValueOnce(new Error('fail'))
    const { container } = renderPage('/consultation-leads?lead=lead-new')
    await flush()

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '확인')
    await act(async () => {
      confirmBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    expect(container.textContent).toContain('상태 변경에 실패했습니다.')
    expect(container.textContent).toContain('미확인')
    expect(patchAdvisorConsultationLead).toHaveBeenCalledTimes(1)
  })
})