import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
import {
  hasPcTopNavigationMenuOverflow,
  resolvePcTopNavigationOverflowMenuPosition,
} from './pcTopNavigationCompactOverflow'
import { usePcTopNavigationOverflow } from './usePcTopNavigationOverflow'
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

const OVERFLOW_MENU_ID = 'pc-top-navigation-overflow-menu'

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
  const [teamMenuManageVisible, setTeamMenuManageVisible] = useState(false)
  const [dynamicNewsletterBoards, setDynamicNewsletterBoards] = useState<DynamicNewsletterBoardMenuItem[]>([])
  const [hoveredGroupLabel, setHoveredGroupLabel] = useState<string | null>(null)
  const [pinnedGroupLabel, setPinnedGroupLabel] = useState<string | null>(null)
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false)
  const [overflowMenuPosition, setOverflowMenuPosition] = useState<{
    top: number
    left: number
    maxHeight: number
  } | null>(null)
  const moreMeasureRef = useRef<HTMLSpanElement | null>(null)
  const overflowMenuRef = useRef<HTMLDivElement | null>(null)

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
  const overflowMeasureKey = useMemo(
    () => groups.map((group) => `${group.label}:${group.items.length}:${group.direct ? 1 : 0}`).join('|'),
    [groups],
  )
  const closeOverflowMenuWithoutFocus = useCallback(() => {
    setOverflowMenuOpen(false)
    setOverflowMenuPosition(null)
  }, [])

  const {
    barRef,
    groupsRef,
    actionsRef,
    navRef,
    visibleGroupCount,
  } = usePcTopNavigationOverflow({
    measureKey: overflowMeasureKey,
    totalGroups: groups.length,
    moreMeasureRef,
    onVisibleGroupCountChange: () => {
      closeOverflowMenuWithoutFocus()
    },
  })

  const menuOverflow = hasPcTopNavigationMenuOverflow(visibleGroupCount, groups.length)
  const overflowGroups = menuOverflow ? groups.slice(visibleGroupCount) : []
  const showOverflowPanel = overflowMenuOpen && menuOverflow && overflowMenuPosition

  const closeSubMenus = useCallback(() => {
    setPinnedGroupLabel(null)
    setHoveredGroupLabel(null)
  }, [])

  const closeOverflowMenu = useCallback((returnFocusToMore = true) => {
    setOverflowMenuOpen(false)
    setOverflowMenuPosition(null)
    if (returnFocusToMore) {
      requestAnimationFrame(() => {
        navRef.current?.querySelector<HTMLButtonElement>('.pc-top-navigation__more')?.focus()
      })
    }
  }, [navRef])

  const updateOverflowMenuPosition = useCallback(() => {
    const button = navRef.current?.querySelector<HTMLElement>('.pc-top-navigation__more')
    if (!button) {
      return
    }
    const rect = button.getBoundingClientRect()
    const menuWidth = overflowMenuRef.current?.getBoundingClientRect().width ?? 0
    setOverflowMenuPosition(
      resolvePcTopNavigationOverflowMenuPosition({
        anchorLeft: rect.left,
        anchorBottom: rect.bottom,
        menuWidth,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    )
  }, [navRef])

  useLayoutEffect(() => {
    if (!overflowMenuOpen || !menuOverflow) {
      return
    }
    // Measured width is only available after the menu mounts; re-clamp before paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- DOM layout sync (see PersonalBinderOverflowMenu)
    updateOverflowMenuPosition()
  }, [
    overflowMenuOpen,
    menuOverflow,
    updateOverflowMenuPosition,
    visibleGroupCount,
    overflowMeasureKey,
    overflowGroups.length,
  ])

  useEffect(() => {
    if (!overflowMenuOpen) {
      return
    }
    const handleReposition = () => updateOverflowMenuPosition()
    window.addEventListener('resize', handleReposition)
    window.addEventListener('scroll', handleReposition, true)
    return () => {
      window.removeEventListener('resize', handleReposition)
      window.removeEventListener('scroll', handleReposition, true)
    }
  }, [overflowMenuOpen, updateOverflowMenuPosition, visibleGroupCount, overflowMeasureKey])

  useEffect(() => {
    function handleDocumentMouseDown(event: MouseEvent) {
      const target = event.target as Node | null
      if (!target) {
        return
      }

      const moreButton = navRef.current?.querySelector('.pc-top-navigation__more')
      const inOverflowUi =
        overflowMenuRef.current?.contains(target) ||
        (moreButton instanceof Node && moreButton.contains(target))

      if (overflowMenuOpen && !inOverflowUi) {
        closeOverflowMenu(false)
      }

      if (!navRef.current?.contains(target)) {
        setPinnedGroupLabel(null)
        return
      }

      if (overflowMenuRef.current?.contains(target)) {
        return
      }

      setPinnedGroupLabel(null)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
        return
      }
      if (overflowMenuOpen) {
        event.stopPropagation()
        closeOverflowMenu()
        return
      }
      setPinnedGroupLabel(null)
      setHoveredGroupLabel(null)
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [closeOverflowMenu, overflowMenuOpen, navRef])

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

  const activeGroupIndex = activeGroup
    ? groups.findIndex((group) => group.label === activeGroup.label)
    : -1
  const activeGroupInOverflow = activeGroupIndex >= visibleGroupCount

  const openGroupLabel = hoveredGroupLabel ?? pinnedGroupLabel
  const openGroup = openGroupLabel
    ? groups.find((group) => !group.direct && group.label === openGroupLabel) ?? null
    : null

  const navigateMenuItem = (item: LinkEntry) => {
    const isDisabled = Boolean(item.disabled || item.preparing)
    if (isDisabled) {
      return
    }
    if (!item.path.trim() || item.path === '#') {
      return
    }
    navigate(resolveEntitlementMenuNavigationPath(item, billingSummary))
    closeSubMenus()
    closeOverflowMenu(false)
  }

  const renderGroupButton = (group: MenuGroup, index: number) => {
    const isOverflowHidden = menuOverflow && index >= visibleGroupCount
    const isActive = activeGroup?.label === group.label
    const isOpen = openGroupLabel === group.label
    const isPinned = pinnedGroupLabel === group.label
    const groupBadgeLabels = resolvePcMenuGroupBadgeLabels(group.items)
    return (
      <button
        key={group.label}
        type="button"
        className={[
          'pc-top-navigation__group',
          isActive ? 'pc-top-navigation__group--active' : '',
          isOpen ? 'pc-top-navigation__group--open' : '',
          isPinned ? 'pc-top-navigation__group--pinned' : '',
          isOverflowHidden ? 'pc-top-navigation__group--overflow-hidden' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        tabIndex={isOverflowHidden ? -1 : undefined}
        aria-hidden={isOverflowHidden ? true : undefined}
        aria-haspopup={!isOverflowHidden && !group.direct ? 'menu' : undefined}
        aria-expanded={!isOverflowHidden && !group.direct ? isOpen : undefined}
        aria-current={!isOverflowHidden && group.direct && isActive ? 'page' : undefined}
        onMouseEnter={() => {
          if (isOverflowHidden) {
            return
          }
          if (group.direct) {
            closeSubMenus()
          } else {
            setHoveredGroupLabel(group.label)
          }
        }}
        onFocus={() => {
          if (isOverflowHidden) {
            return
          }
          if (group.direct) {
            closeSubMenus()
          } else {
            setHoveredGroupLabel(group.label)
          }
        }}
        onClick={(event) => {
          if (isOverflowHidden) {
            return
          }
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
  }

  return (
    <nav
      ref={navRef}
      className="pc-top-navigation pc-top-navigation--dropdown"
      aria-label="PC 상단 주요 메뉴"
      onMouseLeave={() => setHoveredGroupLabel(null)}
    >
      <span className="pc-top-navigation__wordmark">ONE <strong>FC</strong></span>
      <div className="pc-top-navigation__bar" ref={barRef}>
        <div
          ref={groupsRef}
          className="pc-top-navigation__groups"
          role="menubar"
          aria-label="PC 업무 대분류 메뉴"
        >
          {groups.map((group, index) => renderGroupButton(group, index))}
          {menuOverflow ? (
            <FormButton
              htmlType="button"
              variant="secondary"
              className={[
                'pc-top-navigation__group',
                'pc-top-navigation__more',
                overflowMenuOpen ? 'pc-top-navigation__group--open' : '',
                activeGroupInOverflow ? 'pc-top-navigation__group--active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-haspopup="menu"
              aria-expanded={overflowMenuOpen}
              aria-controls={OVERFLOW_MENU_ID}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                closeSubMenus()
                setOverflowMenuOpen((open) => {
                  const next = !open
                  if (next) {
                    updateOverflowMenuPosition()
                  }
                  return next
                })
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  closeSubMenus()
                  setOverflowMenuOpen((open) => {
                    const next = !open
                    if (next) {
                      updateOverflowMenuPosition()
                    }
                    return next
                  })
                }
              }}
            >
              <span className="pc-top-navigation__group-label">더보기 ▾</span>
            </FormButton>
          ) : null}
          <span
            ref={moreMeasureRef}
            className="pc-top-navigation__group pc-top-navigation__more-measure"
            aria-hidden
          >
            <span className="pc-top-navigation__group-label">더보기 ▾</span>
          </span>
        </div>

        <div ref={actionsRef} className="pc-top-navigation__actions" aria-label="PC 상단 액션">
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

      {showOverflowPanel ? (
        <div
          ref={overflowMenuRef}
          id={OVERFLOW_MENU_ID}
          className="pc-top-navigation__overflow-menu"
          role="menu"
          aria-label="더보기 메뉴"
          style={{
            position: 'fixed',
            top: overflowMenuPosition.top,
            left: overflowMenuPosition.left,
            maxHeight: overflowMenuPosition.maxHeight,
          }}
        >
          {overflowGroups.map((group, groupIndex) => {
            if (group.direct) {
              const item = group.items[0]
              if (!item) {
                return null
              }
              const isDisabled = Boolean(item.disabled || item.preparing)
              const isActive =
                !isDisabled &&
                item.path.trim() !== '' &&
                item.path !== '#' &&
                isActivePcNavigationPath(location.pathname, item.path, location.search)
              const groupBadgeLabels = resolvePcMenuGroupBadgeLabels(group.items)
              return (
                <FormButton
                  key={`overflow-direct-${group.label}`}
                  htmlType="button"
                  variant="secondary"
                  className={`pc-top-navigation__overflow-item${isActive ? ' pc-top-navigation__overflow-item--active' : ''}`}
                  disabled={isDisabled}
                  role="menuitem"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => navigateMenuItem(item)}
                >
                  <span className="pc-top-navigation__overflow-item-label">{group.label}</span>
                  <PcMenuEntitlementBadges
                    labels={groupBadgeLabels}
                    className="pc-top-navigation__overflow-item-badges"
                  />
                </FormButton>
              )
            }

            return (
              <div
                key={`overflow-section-${group.label}-${groupIndex}`}
                className="pc-top-navigation__overflow-section"
                role="presentation"
              >
                <div className="pc-top-navigation__overflow-section-title">{group.label}</div>
                <div className="pc-top-navigation__overflow-section-items">
                  {group.items.map((item, index) => {
                    const isDisabled = Boolean(item.disabled || item.preparing)
                    const isActive =
                      !isDisabled &&
                      item.path.trim() !== '' &&
                      item.path !== '#' &&
                      isActivePcNavigationPath(location.pathname, item.path, location.search)

                    return (
                      <FormButton
                        key={`overflow-${item.path}-${item.label}-${index}`}
                        htmlType="button"
                        variant="secondary"
                        className={`pc-top-navigation__overflow-item${isActive ? ' pc-top-navigation__overflow-item--active' : ''}`}
                        disabled={isDisabled}
                        role="menuitem"
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => navigateMenuItem(item)}
                      >
                        <span className="pc-top-navigation__overflow-item-label">{item.label}</span>
                        <PcMenuEntitlementBadges
                          badge={item.badge}
                          className="pc-top-navigation__overflow-item-badges"
                          chipClassName="pc-top-navigation__overflow-item-badge"
                        />
                      </FormButton>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      ) : null}

      {openGroup && !(menuOverflow && groups.findIndex((g) => g.label === openGroup.label) >= visibleGroupCount) ? (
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