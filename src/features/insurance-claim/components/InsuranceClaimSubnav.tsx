import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import useIsMobile from '../../../hooks/useIsMobile'
import { useAuth } from '../../auth/AuthProvider'
import { CustomerWorkspaceTabs } from '../../customers/components/workspace/CustomerWorkspaceTabs'
import '../../customers/components/workspace/CustomerWorkspacePageShell.css'
import '../../sms/sms-module.css'

const tabs = [
  { id: 'new', label: '신규 청구', path: '/insurance-claim/new' },
  { id: 'history', label: '청구내역', path: '/insurance-claim/requests' },
  { id: 'inbox', label: '고객 앱 접수 청구', path: '/claim-requests?claimTab=inbox' },
  { id: 'management', label: '청구관리', path: '/claim-requests' },
]

function subnavLinkClass(isActive: boolean): string {
  return `filter-button insurance-claim-subnav__link${isActive ? ' filter-button--workspace-active' : ''}`
}

export function claimIndexTab(pathname: string, search: string) {
  if (pathname === '/claim-requests') {
    return new URLSearchParams(search).get('claimTab') === 'inbox' ? 'inbox' : 'management'
  }
  if (pathname.startsWith('/insurance-claim/requests') || pathname.endsWith('/detail')) return 'history'
  return 'new'
}

export default function InsuranceClaimSubnav({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const isMobile = useIsMobile()

  if (user?.role !== 'USER') {
    return (
      <nav className="insurance-claim-subnav" aria-label="보험청구">
        {tabs.slice(0, 2).map(({ id, path, label }) => (
          <NavLink key={id} to={path} end={id === 'new'} className={({ isActive }) => subnavLinkClass(isActive)}>
            {label}
          </NavLink>
        ))}
      </nav>
    )
  }

  return (
    <nav className={`claim-index-tabs sms-module__index-tabs sms-module__index-tabs--${isMobile ? 'mobile' : 'pc'}`} aria-label="보험청구">
      <CustomerWorkspaceTabs
        activeTabId={claimIndexTab(location.pathname, location.search)}
        ariaLabel="보험청구 업무 탭"
        tabs={tabs.map(({ id, path, label }) => ({
          id, label,
          onSelect: () => {
            if (location.pathname + location.search === path) return
            if (onNavigate) onNavigate(path)
            else navigate(path)
          },
        }))}
      />
    </nav>
  )
}
