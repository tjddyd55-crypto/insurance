// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()

const locationState = vi.hoisted(() => ({
  pathname: '/dashboard',
  search: '',
}))

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useLocation: () => ({
      pathname: locationState.pathname,
      search: locationState.search,
      hash: '',
      state: null,
      key: 'test',
    }),
  }
})

vi.mock('../../features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'u1', role: 'USER', gaCode: 'GA10', gaName: '테스트', teamId: '' },
    token: 'token',
  }),
}))

vi.mock('../../features/ai-secretary/context/AiSecretaryContext', () => ({
  useAiSecretary: () => ({
    presentationMode: 'closed',
    toggle: vi.fn(),
    canUse: false,
  }),
}))

vi.mock('../../features/insurance-billing/hooks/useInsuranceBillingSummary', () => ({
  useInsuranceBillingSummary: () => ({ summary: null }),
}))

vi.mock('../../features/public-advisor/hooks/useAdvisorConsultationLeadNewCount', () => ({
  useAdvisorConsultationLeadNewCount: () => 0,
}))

vi.mock('../../features/team/api/teamApi', () => ({
  fetchTeamMembers: vi.fn(() => Promise.resolve({ ownerId: '' })),
}))

vi.mock('../../features/insurer-news/services/insurerNews.service', () => ({
  listVisibleNewsletterBoards: vi.fn(() => Promise.resolve([])),
}))

vi.mock('../../features/notification/components/NotificationBell', () => ({
  NotificationBell: () => <span data-testid="notification-bell" />,
}))

vi.mock('../../features/insurance-billing/components/BillingStatusBadge', () => ({
  default: () => <span data-testid="billing-badge" />,
}))

const overflowState = vi.hoisted(() => ({
  visibleGroupCount: 999,
  setVisible: (next: number) => {
    overflowState.visibleGroupCount = next
  },
}))

const overflowNavRef = vi.hoisted(() => ({ current: null as HTMLElement | null }))

vi.mock('./usePcTopNavigationOverflow', () => ({
  usePcTopNavigationOverflow: () => ({
    barRef: { current: null },
    groupsRef: { current: null },
    actionsRef: { current: null },
    navRef: overflowNavRef,
    visibleGroupCount: overflowState.visibleGroupCount,
    remeasure: vi.fn(),
  }),
}))

const { default: PCTopNavigation } = await import('./PCTopNavigation')

function renderNav() {
  const host = document.createElement('div')
  host.className = 'pc-root'
  document.body.append(host)
  const root = createRoot(host)
  act(() => {
    root.render(
      <MemoryRouter>
        <PCTopNavigation showNotification onLogout={vi.fn()} />
      </MemoryRouter>,
    )
  })
  return { host, root }
}

describe('PCTopNavigation overflow menu', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    navigateMock.mockReset()
    locationState.pathname = '/dashboard'
    overflowState.setVisible(999)
  })

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
  })

  it('does not show 더보기 when all groups fit', () => {
    ;({ host, root } = renderNav())
    expect(document.querySelector('.pc-top-navigation__more')).toBeNull()
    expect(document.querySelector('.pc-top-navigation__menu-btn')).toBeNull()
  })

  it('shows 더보기 and lists only hidden top-level items in overflow menu', async () => {
    overflowState.setVisible(2)
    ;({ host, root } = renderNav())

    const moreBtn = document.querySelector('.pc-top-navigation__more') as HTMLButtonElement
    expect(moreBtn).not.toBeNull()
    expect(moreBtn.textContent).toContain('더보기')

    await act(async () => {
      moreBtn.click()
      await Promise.resolve()
    })

    const menu = document.getElementById('pc-top-navigation-overflow-menu')
    expect(menu).not.toBeNull()
    const overflowLabels = Array.from(menu?.querySelectorAll('.pc-top-navigation__overflow-item-label') ?? [])
      .map((node) => node.textContent?.trim())
      .filter(Boolean)
    expect(overflowLabels.some((label) => label === '대시보드')).toBe(false)
    expect(overflowLabels.length).toBeGreaterThan(0)
  })

  it('keeps overflow menu inside viewport horizontal padding when opened', async () => {
    overflowState.setVisible(2)
    const viewportPadding = 8
    const innerWidth = 1024
    vi.stubGlobal('innerWidth', innerWidth)
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: innerWidth,
    })

    ;({ host, root } = renderNav())
    const moreBtn = document.querySelector('.pc-top-navigation__more') as HTMLButtonElement
    const moreLeft = 709
    moreBtn.getBoundingClientRect = () => new DOMRect(moreLeft, 12, 88, 36) as DOMRect

    await act(async () => {
      moreBtn.click()
      await Promise.resolve()
    })

    const menu = document.getElementById('pc-top-navigation-overflow-menu') as HTMLDivElement
    expect(menu).not.toBeNull()
    expect(menu.style.position).toBe('fixed')

    const menuWidth = 320
    menu.getBoundingClientRect = () => new DOMRect(0, 0, menuWidth, 200) as DOMRect

    await act(async () => {
      window.dispatchEvent(new Event('resize'))
      await Promise.resolve()
    })

    const left = Number.parseFloat(menu.style.left)
    expect(Number.isFinite(left)).toBe(true)
    expect(left + menuWidth).toBeLessThanOrEqual(innerWidth - viewportPadding)
    expect(left).toBeGreaterThanOrEqual(viewportPadding)
  })

  it('highlights 더보기 when active route is in overflow', () => {
    overflowState.setVisible(1)
    locationState.pathname = '/customers'
    ;({ host, root } = renderNav())
    const moreBtn = document.querySelector('.pc-top-navigation__more')
    expect(moreBtn?.classList.contains('pc-top-navigation__group--active')).toBe(true)
  })

  it('closes overflow menu on outside click and ESC and returns focus to 더보기', async () => {
    overflowState.setVisible(2)
    ;({ host, root } = renderNav())
    const moreBtn = document.querySelector('.pc-top-navigation__more') as HTMLButtonElement
    await act(async () => {
      moreBtn.focus()
      moreBtn.click()
      await Promise.resolve()
    })
    expect(document.getElementById('pc-top-navigation-overflow-menu')).not.toBeNull()

    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      await Promise.resolve()
    })
    expect(document.getElementById('pc-top-navigation-overflow-menu')).toBeNull()

    await act(async () => {
      moreBtn.click()
      await Promise.resolve()
    })
    document.body.focus()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await Promise.resolve()
    })
    expect(document.getElementById('pc-top-navigation-overflow-menu')).toBeNull()
    await act(async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
    })
    expect(document.activeElement).toBe(moreBtn)
  })

  it('navigates and closes overflow menu when an overflow item is clicked', async () => {
    overflowState.setVisible(0)
    ;({ host, root } = renderNav())
    const moreBtn = document.querySelector('.pc-top-navigation__more') as HTMLButtonElement
    await act(async () => {
      moreBtn.click()
      await Promise.resolve()
    })
    const dashboardItem = Array.from(
      document.querySelectorAll('.pc-top-navigation__overflow-item'),
    ).find((node) => node.textContent?.includes('대시보드')) as HTMLButtonElement
    expect(dashboardItem).toBeTruthy()
    await act(async () => {
      dashboardItem.click()
      await Promise.resolve()
    })
    expect(navigateMock).toHaveBeenCalled()
    expect(document.getElementById('pc-top-navigation-overflow-menu')).toBeNull()
  })
})