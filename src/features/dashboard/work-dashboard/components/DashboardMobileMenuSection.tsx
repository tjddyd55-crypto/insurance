import { useLocation, useNavigate } from 'react-router-dom'
import { FormButton } from '../../../../components/form'
import { isActivePcNavigationPath } from '../../../../components/layout/pcNavigationUtils'
import { resolveEntitlementMenuNavigationPath } from '../../../entitlements/featureEntitlementGuard'
import type { CheckoutSummary } from '../../../insurance-billing/api/insuranceBillingApi'
import type { GaTenantDashboardMenuEntry } from '../../gaTenantMenu'

type Props = {
  menuItems: GaTenantDashboardMenuEntry[]
  billingSummary?: CheckoutSummary | null
  showStaffReadOnlyNote: boolean
  onLogout: () => void
}

export function DashboardMobileMenuSection({ menuItems, billingSummary, showStaffReadOnlyNote, onLogout }: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const pathname = location.pathname

  return (
    <section className="dashboard-mobile-menu" aria-label="전체 메뉴">
      <h2 className="dashboard-mobile-menu__title">전체 메뉴</h2>
      {showStaffReadOnlyNote ? (
        <p className="dashboard-menu-note" role="status">
          GA_STAFF 계정은 연락처 관련 입력 화면 일부가 <strong>읽기 전용</strong>입니다. 저장·등록은 GA
          관리자만 가능합니다.
        </p>
      ) : null}
      <nav className="menu-card dashboard-menu-card" aria-label="전체 메뉴">
        {menuItems.map((entry, idx) => {
          if (entry.type === 'divider') {
            return (
              <div
                key={`menu-divider-${idx}`}
                className="menu-card__divider my-3 border-t border-[var(--border-default)]"
                role="presentation"
              />
            )
          }
          if (entry.type === 'section') {
            return (
              <div key={`menu-section-${idx}`} className="menu-card__section" role="presentation">
                {entry.label}
              </div>
            )
          }
          const isDisabled = Boolean(entry.disabled || entry.preparing)
          const isActive =
            !isDisabled &&
            Boolean(entry.path) &&
            entry.path !== '#' &&
            isActivePcNavigationPath(pathname, entry.path, location.search)
          return (
            <FormButton
              key={`${entry.path}-${entry.label}-${idx}`}
              htmlType="button"
              variant="action"
              className={`menu-item${isActive ? ' active' : ''}${isDisabled ? ' menu-item--disabled' : ''}`}
              disabled={isDisabled}
              onClick={() => {
                if (isDisabled) {
                  return
                }
                if (!entry.path.trim() || entry.path === '#') {
                  return
                }
                navigate(resolveEntitlementMenuNavigationPath(entry, billingSummary))
              }}
            >
              <span className="menu-item__label">{entry.label}</span>
              {entry.badge ? <span className="menu-item__badge">{entry.badge}</span> : null}
            </FormButton>
          )
        })}
      </nav>
      <FormButton
        className="button button--secondary button--full dashboard-logout"
        htmlType="button"
        variant="secondary"
        onClick={onLogout}
      >
        로그아웃
      </FormButton>
    </section>
  )
}