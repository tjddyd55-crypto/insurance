import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FormButton } from '../form'
import { useAuth } from '../../features/auth/AuthProvider'
import {
  buildAppMenuForSession,
  type DynamicNewsletterBoardMenuItem,
  type GaTenantDashboardMenuEntry,
} from '../../features/dashboard/gaTenantMenu'
import { fetchTeamMembers } from '../../features/team/api/teamApi'
import { listVisibleNewsletterBoards } from '../../features/insurer-news/services/insurerNews.service'
import { mapNewsletterBoardsToMenuItems } from '../../features/insurer-news/utils/newsletterBoardMenuLinks'
import { NotificationBell } from '../../features/notification/components/NotificationBell'
import BillingStatusBadge from '../../features/insurance-billing/components/BillingStatusBadge'
import { useInsuranceBillingSummary } from '../../features/insurance-billing/hooks/useInsuranceBillingSummary'
import {
  resolveEntitlementMenuNavigationPath,
  resolveHasActivePaidAccess,
} from '../../features/entitlements/featureEntitlementGuard'
import { isActivePcNavigationPath } from './pcNavigationUtils'
import { PcMenuEntitlementBadges } from './PcMenuEntitlementBadges'
import { resolvePcMenuGroupBadgeLabels } from './pcMenuGroupBadge'
import { useAiSecretary } from '../../features/ai-secretary/context/AiSecretaryContext'
import { useAdvisorConsultationLeadNewCount } from '../../features/public-advisor/hooks/useAdvisorConsultationLeadNewCount'
import { applyConsultationLeadMenuBadge } from '../../features/public-advisor/utils/applyConsultationLeadMenuBadge'
import './pc-top-navigation.css'

type LinkEntry = Extract<GaTenantDashboardMenuEntry, { type: 'link' }>

type MenuGroup = {
  label: string
  items: LinkEntry[]
  direct?: boolean
}

type Props = {
  showNotification?: boolean
  onLogout?: () => void
}

function buildMenuGroups(entries: GaTenantDashboardMenuEntry[]): MenuGroup[] {
  const groups: MenuGroup[] = []
  let currentGroup: MenuGroup | null = null

  for (const entry of entries.filter(Boolean)) {
    if (entry.type === 'divider') {
      continue
    }
    if (entry.type === 'section') {
      currentGroup = { label: entry.label, items: [] }
      groups.push(currentGroup)
      continue
    }
    if (entry.directTopLevel) {
      groups.push({ label: entry.label, items: [entry], direct: true })
      currentGroup = null
      continue
    }
    if (!currentGroup) {
      currentGroup = { label: '메뉴', items: [] }
      groups.push(currentGroup)
    }
    currentGroup.items.push(entry)
  }

  return groups.filter((group) => group.items.length > 0)
}

export default function PCTopNavigation({
  showNotification = false,
  onLogout,
}: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, token } = useAuth()
  const {
    presentationMode,
    toggle: toggleAiSecretary,
    canUse: canUseAiSecretary,
  } = useAiSecretary()
  const aiButtonActive = presentationMode === 'side_panel' || presentationMode === 'full_page'
  const menuRef = useRef<HTMLElement | null>(null)
  const [teamMenuManageVisible, setTeamMenuManageVisible] = useState(false)
  const [dynamicNewsletterBoards, setDynamicNewsletterBoards] = useState<DynamicNewsletterBoardMenuItem[]>([])
  const [hoveredGroupLabel, setHoveredGroupLabel] = useState<string | null>(null)
  const [pinnedGroupLabel, setPinnedGroupLabel] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) {
        return
      }
      if (!token?.trim() || !user?.id) {
        setTeamMenuManageVisible(false)
        return
      }
      if (user?.role !== 'USER') {
        setTeamMenuManageVisible(false)
        return
      }
      if (!user?.teamId?.trim()) {
        setTeamMenuManageVisible(false)
        return
      }
      void fetchTeamMembers(token)
        .then((data) => {
          if (cancelled) {
            return
          }
          const ownerId = data.ownerId?.trim() ?? ''
          setTeamMenuManageVisible(Boolean(ownerId && ownerId === user?.id))
        })
        .catch(() => {
          if (!cancelled) {
            setTeamMenuManageVisible(false)
          }
        })
    })
    return () => {
      cancelled = true
    }
  }, [token, user?.id, user?.role, user?.teamId])

  useEffect(() => {
    let cancelled = false
    if (!token?.trim() || (user?.role !== 'USER' && user?.role !== 'GA_STAFF')) {
      // GA_ADMIN 은 관리 메뉴만 쓰므로 동적 소식지 업로드 메뉴를 주입하지 않는다.
      setDynamicNewsletterBoards([])
      return () => {
        cancelled = true
      }
    }
    void listVisibleNewsletterBoards(token)
      .then((boards) => {
        if (cancelled) {
          return
        }
        setDynamicNewsletterBoards(mapNewsletterBoardsToMenuItems(boards))
      })
      .catch(() => {
        if (!cancelled) {
          setDynamicNewsletterBoards([])
        }
      })
    return () => {
      cancelled = true
    }
  }, [token, user?.role])

  useEffect(() => {
    function handleDocumentMouseDown(event: MouseEvent) {
      const target = event.target as Node | null
      if (!target || menuRef.current?.contains(target)) {
        return
      }
      setPinnedGroupLabel(null)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setPinnedGroupLabel(null)
        setHoveredGroupLabel(null)
      }
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const { summary: billingSummary } = useInsuranceBillingSummary()
  const hasActivePaidAccess = resolveHasActivePaidAccess(user, billingSummary)
  const consultationLeadNewCount = useAdvisorConsultationLeadNewCount(token, user?.role)

  const items = useMemo(() => {
    const base = buildAppMenuForSession(user?.role, user?.gaCode, user?.gaName, {
      teamMenuManageVisible,
      dynamicNewsletterBoards,
      subscriptionExpired: user?.role === 'USER' && user?.subscription?.effectiveStatus === 'EXPIRED',
      hasActivePaidAccess,
    })
    return applyConsultationLeadMenuBadge(base, consultationLeadNewCount)
  }, [
    teamMenuManageVisible,
    dynamicNewsletterBoards,
    user?.role,
    user?.gaCode,
    user?.gaName,
    user?.subscription?.effectiveStatus,
    hasActivePaidAccess,
    consultationLeadNewCount,
  ])

  const groups = useMemo(() => buildMenuGroups(items), [items])
  const activeGroup = useMemo(() => {
    return groups.find((group) =>
      group.items.some((item) =>
        !item.disabled &&
        !item.preparing &&
        item.path.trim() !== '' &&
        item.path !== '#' &&
        isActivePcNavigationPath(location.pathname, item.path, location.search),
      ),
    )
  }, [groups, location.pathname, location.search])

  const openGroupLabel = hoveredGroupLabel ?? pinnedGroupLabel
  const openGroup = openGroupLabel
    ? groups.find((group) => !group.direct && group.label === openGroupLabel) ?? null
    : null

  const closeSubMenus = () => {
    setPinnedGroupLabel(null)
    setHoveredGroupLabel(null)
  }

  return (
    <nav
      ref={menuRef}
      className="pc-top-navigation pc-top-navigation--dropdown"
      aria-label="PC 상단 주요 메뉴"
      onMouseLeave={() => setHoveredGroupLabel(null)}
    >
      <div className="pc-top-navigation__bar">
        <span className="pc-top-navigation__wordmark">ONE <strong>FC</strong></span>
        <div className="pc-top-navigation__groups" role="menubar" aria-label="PC 업무 대분류 메뉴">
          {groups.map((group) => {
            const isActive = activeGroup?.label === group.label
            const isOpen = openGroupLabel === group.label
            const isPinned = pinnedGroupLabel === group.label
            const groupBadgeLabels = resolvePcMenuGroupBadgeLabels(group.items)
            return (
              <button
                key={group.label}
                type="button"
                className={`pc-top-navigation__group${isActive ? ' pc-top-navigation__group--active' : ''}${isOpen ? ' pc-top-navigation__group--open' : ''}${isPinned ? ' pc-top-navigation__group--pinned' : ''}`}
                aria-haspopup={group.direct ? undefined : "menu"}
                aria-expanded={group.direct ? undefined : isOpen}
                aria-current={group.direct && isActive ? "page" : undefined}
                onMouseEnter={() => { if (group.direct) closeSubMenus(); else setHoveredGroupLabel(group.label) }}
                onFocus={() => { if (group.direct) closeSubMenus(); else setHoveredGroupLabel(group.label) }}
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (group.direct) {
                    const item = group.items[0]
                    closeSubMenus()
                    if (item && !item.disabled && !item.preparing && item.path.trim() && item.path !== '#') {
                      navigate(resolveEntitlementMenuNavigationPath(item, billingSummary))
                    }
                    return
                  }
                  setPinnedGroupLabel((current) => (current === group.label ? null : group.label))
                  setHoveredGroupLabel(group.label)
                }}
              >
                <span className="pc-top-navigation__group-label">{group.label}</span>
                <PcMenuEntitlementBadges
                  labels={groupBadgeLabels}
                  className="pc-top-navigation__group-badges"
                />
              </button>
            )
          })}
        </div>

        <div className="pc-top-navigation__actions" aria-label="PC 상단 액션">
          {canUseAiSecretary ? (
            <FormButton
              htmlType="button"
              variant="secondary"
              className={[
                'pc-top-navigation__ai',
                aiButtonActive ? 'pc-top-navigation__ai--active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-pressed={aiButtonActive}
              onClick={() => toggleAiSecretary()}
            >
              AI
            </FormButton>
          ) : null}
          <BillingStatusBadge />
          {showNotification ? (
            <NotificationBell variant="workspaceHeader" />
          ) : null}
          {onLogout ? (
            <FormButton
              htmlType="button"
              variant="secondary"
              className="pc-top-navigation__logout"
              onClick={onLogout}
            >
              로그아웃
            </FormButton>
          ) : null}
        </div>
      </div>

      {openGroup ? (
        <div className="pc-top-navigation__dropdown" role="menu" aria-label={`${openGroup.label} 하위 메뉴`}>
          <div className="pc-top-navigation__dropdown-items">
            {openGroup.items.map((item, index) => {
              const isDisabled = Boolean(item.disabled || item.preparing)
              const isActive =
                !isDisabled &&
                item.path.trim() !== '' &&
                item.path !== '#' &&
                isActivePcNavigationPath(location.pathname, item.path, location.search)

              return (
                <FormButton
                  key={`${item.path}-${item.label}-${index}`}
                  htmlType="button"
                  variant="secondary"
                  className={`pc-top-navigation__item${isActive ? ' pc-top-navigation__item--active' : ''}`}
                  disabled={isDisabled}
                  role="menuitem"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    if (isDisabled) {
                      return
                    }
                    if (!item.path.trim() || item.path === '#') {
                      return
                    }
                    navigate(resolveEntitlementMenuNavigationPath(item, billingSummary))
                    closeSubMenus()
                  }}
                >
                  <span className="pc-top-navigation__item-label">{item.label}</span>
                  <PcMenuEntitlementBadges
                    badge={item.badge}
                    className="pc-top-navigation__item-badges"
                    chipClassName="pc-top-navigation__item-badge"
                  />
                </FormButton>
              )
            })}
          </div>
        </div>
      ) : null}
    </nav>
  )
}
