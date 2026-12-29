// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useLocation: () => ({ pathname: '/dashboard', search: '', hash: '', state: null, key: 'test' }),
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

const compactState = vi.hoisted(() => ({
  isCompact: false,
  setCompact: (next: boolean) => {
    compactState.isCompact = next
  },
}))

const compactNavRef = vi.hoisted(() => ({ current: null as HTMLElement | null }))

vi.mock('./usePcTopNavigationCompact', () => ({
  usePcTopNavigationCompact: () => ({
    barRef: { current: null },
    groupsRef: { current: null },
    actionsRef: { current: null },
    navRef: compactNavRef,
    isCompact: compactState.isCompact,
    chromeBottomPx: 44,
    remeasure: vi.fn(),
  }),
}))

const { default: PCTopNavigation } = await import('./PCTopNavigation')

function renderNav(extra?: ReactNode) {
  const host = document.createElement('div')
  host.className = 'pc-root'
  document.body.append(host)
  const root = createRoot(host)
  act(() => {
    root.render(
      <MemoryRouter>
        {extra}
        <PCTopNavigation showNotification onLogout={vi.fn()} />
      </MemoryRouter>,
    )
  })
  return { host, root }
}

describe('PCTopNavigation compact drawer', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    navigateMock.mockReset()
    compactState.setCompact(false)
  })

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
  })

  it('does not show hamburger in normal mode', () => {
    ;({ host, root } = renderNav())
    expect(document.querySelector('.pc-top-navigation__menu-btn')).toBeNull()
    expect(document.querySelector('.pc-top-navigation--compact')).toBeNull()
  })

  it('opens drawer with menu sections when compact hamburger is clicked', async () => {
    compactState.setCompact(true)
    ;({ host, root } = renderNav())
    const menuBtn = document.querySelector('.pc-top-navigation__menu-btn') as HTMLButtonElement
    expect(menuBtn).not.toBeNull()
    await act(async () => {
      menuBtn.click()
      await Promise.resolve()
    })
    const drawer = document.getElementById('pc-top-navigation-drawer')
    expect(drawer).not.toBeNull()
    expect(drawer?.querySelector('.pc-top-navigation-drawer__section')?.textContent).toBeTruthy()
    expect(drawer?.querySelectorAll('.pc-top-navigation-drawer__item').length).toBeGreaterThan(0)
  })

  it('toggles hamburger aria-label when drawer opens and closes', async () => {
    compactState.setCompact(true)
    ;({ host, root } = renderNav())
    const menuBtn = document.querySelector('.pc-top-navigation__menu-btn') as HTMLButtonElement
    expect(menuBtn.getAttribute('aria-label')).toBe('메뉴 열기')
    await act(async () => {
      menuBtn.click()
      await Promise.resolve()
    })
    expect(menuBtn.getAttribute('aria-label')).toBe('메뉴 닫기')
    await act(async () => {
      menuBtn.click()
      await Promise.resolve()
    })
    expect(menuBtn.getAttribute('aria-label')).toBe('메뉴 열기')
  })

  it('closes drawer on backdrop click and ESC and returns focus to hamburger', async () => {
    compactState.setCompact(true)
    ;({ host, root } = renderNav())
    const menuBtn = document.querySelector('.pc-top-navigation__menu-btn') as HTMLButtonElement
    await act(async () => {
      menuBtn.click()
      await Promise.resolve()
    })
    const backdrop = document.querySelector('.pc-top-navigation-drawer-backdrop') as HTMLDivElement
    await act(async () => {
      backdrop.click()
      await Promise.resolve()
    })
    expect(document.getElementById('pc-top-navigation-drawer')).toBeNull()
    await act(async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
    })
    expect(document.activeElement).toBe(menuBtn)

    await act(async () => {
      menuBtn.click()
      await Promise.resolve()
    })
    document.body.focus()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await Promise.resolve()
    })
    expect(document.getElementById('pc-top-navigation-drawer')).toBeNull()
    await act(async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
    })
    expect(document.activeElement).toBe(menuBtn)
  })

  it('navigates and closes drawer when a drawer item is clicked', async () => {
    compactState.setCompact(true)
    ;({ host, root } = renderNav())
    const menuBtn = document.querySelector('.pc-top-navigation__menu-btn') as HTMLButtonElement
    await act(async () => {
      menuBtn.click()
      await Promise.resolve()
    })
    const dashboardItem = Array.from(
      document.querySelectorAll('.pc-top-navigation-drawer__item'),
    ).find((node) => node.textContent?.includes('대시보드')) as HTMLButtonElement
    expect(dashboardItem).toBeTruthy()
    await act(async () => {
      dashboardItem.click()
      await Promise.resolve()
    })
    expect(navigateMock).toHaveBeenCalled()
    expect(document.getElementById('pc-top-navigation-drawer')).toBeNull()
  })
})