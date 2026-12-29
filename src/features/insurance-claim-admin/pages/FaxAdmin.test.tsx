// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FaxAdminResponseData } from './faxAdmin/faxAdmin.types'

let isMobileLayout = false

vi.mock('../../../hooks/useIsMobile', () => ({
  default: () => isMobileLayout,
}))

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ token: 'test-token' }),
}))

const apiRequestMock = vi.fn()

vi.mock('../../../lib/apiClient', () => ({
  apiRequest: (...args: unknown[]) => apiRequestMock(...args),
}))

import FaxAdmin from './FaxAdmin'

function mockResponse(overrides?: Partial<FaxAdminResponseData>): FaxAdminResponseData {
  return {
    balance: '1000',
    simulations: [
      {
        month: '2026-01',
        actor: 'user1',
        sent: 3,
        estimated: '300',
        free: 1,
        shortfall: null,
      },
    ],
    config: {
      plan: 'free',
      price: 10,
      freePages: 5,
      grants: [],
      enabled: true,
      unit: 50,
      monthly: 1000,
      limit: 0,
      userLimit: 0,
      rate: 10,
      blocked: [],
      sender: '05012345678',
      scenario: 'ok',
      provider: 'telnyx',
      realSend: false,
    },
    rows: [
      {
        id: 'job-1',
        company: '삼성화재',
        case_id: 99,
        ga_id: 7,
        actor: 'alice',
        pages: 2,
        sent: 2,
        status: 'SUCCESS',
        created_at: '2026-01-15T03:30:00.000Z',
        reason: '',
        estimated: '100',
        confirmed: '100',
        provider: 'telnyx',
      },
      {
        id: 'job-2',
        company: '현대해상',
        case_id: 100,
        ga_id: 7,
        actor: 'bob',
        pages: 1,
        sent: 0,
        status: 'FAILED',
        created_at: '2026-01-16T04:00:00.000Z',
        reason: 'timeout',
        estimated: '50',
        confirmed: null,
        provider: 'telnyx',
      },
    ],
    available: true,
    scenarios: ['ok', 'fail'],
    providers: ['telnyx', 'mock'],
    real: false,
    gaTotals: [
      {
        gaId: 7,
        jobs: 2,
        success: 1,
        failed: 1,
        pages: 3,
        sent: 2,
        estimated: '150',
      },
    ],
    gates: {
      envProvider: 'telnyx',
      envRealSend: false,
      configRealSend: false,
      allRealSend: false,
    },
    connectionStatus: {
      presence: { apiKey: true, connectionId: true },
      fromNumberConfigured: true,
      fromMasked: '050****5678',
      applicationActive: true,
      krWhitelisted: true,
      balance: '9.99',
      applicationName: 'fax-app',
    },
    ...overrides,
  }
}

function renderFaxAdmin() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => {
    root.render(<FaxAdmin />)
  })
  return { container, root }
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve()
  })
}

describe('FaxAdmin', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    isMobileLayout = false
    apiRequestMock.mockReset()
    apiRequestMock.mockImplementation(async (path: string, options?: RequestInit) => {
      if (typeof path === 'string' && path.startsWith('/api/admin/fax?')) {
        return mockResponse()
      }
      if (path === '/api/admin/fax' && options?.method === 'PUT') {
        return {}
      }
      throw new Error(`unexpected apiRequest ${String(path)}`)
    })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-20T00:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
    isMobileLayout = false
  })

  it('applies fax-admin-page--pc root modifier when useIsMobile is false', async () => {
    renderFaxAdmin()
    await flushPromises()
    expect(document.body.innerHTML).toContain('fax-admin-page--pc')
    expect(document.body.innerHTML).not.toContain('fax-admin-page--mobile')
  })

  it('applies fax-admin-page--mobile root modifier when useIsMobile is true', async () => {
    isMobileLayout = true
    renderFaxAdmin()
    await flushPromises()
    expect(document.body.innerHTML).toContain('fax-admin-page--mobile')
  })

  it('renders section titles and row data from API', async () => {
    renderFaxAdmin()
    await flushPromises()
    const html = document.body.innerHTML
    expect(html).toContain('팩스 관리')
    expect(html).toContain('운영 상태 · 연결')
    expect(html).toContain('조회 조건')
    expect(html).toContain('사용 현황')
    expect(html).toContain('발송 내역')
    expect(html).toContain('요금 · 잔액')
    expect(html).toContain('공급업체 및 이용 설정')
    expect(html).toContain('삼성화재')
    expect(html).toContain('alice')
  })

  it('renders labeled search input for history filter', async () => {
    renderFaxAdmin()
    await flushPromises()
    expect(document.body.textContent).toContain('발송 내역 검색')
    const input = document.querySelector(
      'input[placeholder="보험회사, 사용자, GA, 청구번호, 상태"]',
    )
    expect(input).toBeTruthy()
  })

  it('sets start to month start when 이번 달 is clicked', async () => {
    renderFaxAdmin()
    await flushPromises()
    const monthBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '이번 달',
    )
    await act(async () => {
      monthBtn?.click()
    })
    const start = document.querySelector('input[aria-label="시작일"]') as HTMLInputElement
    const end = document.querySelector('input[aria-label="종료일"]') as HTMLInputElement
    expect(start.value).toBe('2026-01-01')
    expect(end.value).toBe('2026-01-20')
  })

  it('sets start and end to today when 오늘 is clicked', async () => {
    renderFaxAdmin()
    await flushPromises()
    const buttons = Array.from(document.querySelectorAll('button'))
    const todayBtn = buttons.find((b) => b.textContent?.trim() === '오늘')
    expect(todayBtn).toBeTruthy()
    await act(async () => {
      todayBtn?.click()
    })
    const start = document.querySelector('input[aria-label="시작일"]') as HTMLInputElement
    const end = document.querySelector('input[aria-label="종료일"]') as HTMLInputElement
    expect(start.value).toBe('2026-01-20')
    expect(end.value).toBe('2026-01-20')
  })

  it('calls PUT /api/admin/fax when 설정 저장 is clicked', async () => {
    renderFaxAdmin()
    await flushPromises()
    const saveBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '설정 저장',
    )
    expect(saveBtn).toBeTruthy()
    await act(async () => {
      saveBtn?.click()
      await Promise.resolve()
    })
    await flushPromises()
    expect(apiRequestMock).toHaveBeenCalledWith(
      '/api/admin/fax',
      expect.objectContaining({ method: 'PUT' }),
    )
    expect(document.body.textContent).toContain('설정을 저장했습니다.')
  })
})