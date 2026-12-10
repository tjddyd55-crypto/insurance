import { useLocation, useNavigate } from 'react-router-dom'
import {
  CustomerWorkspaceTabs,
  type CustomerWorkspaceTabItem,
} from '../../customers/components/workspace/CustomerWorkspaceTabs'
import '../../customers/components/workspace/CustomerWorkspacePageShell.css'
import type { SmsModuleTab } from '../types/sms.types'

export type SmsModuleNavActiveId = SmsModuleTab | 'automations' | 'reference'

type NavItem = {
  id: SmsModuleNavActiveId
  label: string
  path: string
}

const SMS_MODULE_NAV_ITEMS: NavItem[] = [
  { id: 'send', label: '즉시 발송', path: '/sms/send' },
  { id: 'reservations', label: '예약 발송', path: '/sms/reservations' },
  { id: 'automations', label: '자동발송', path: '/sms/automations' },
  { id: 'groups', label: '그룹발송', path: '/sms/groups' },
  { id: 'templates', label: '템플릿관리', path: '/sms/templates' },
  { id: 'history', label: '발송내역', path: '/sms/history' },
  { id: 'reference', label: 'AI 참고자료', path: '/sms/automations?section=reference' },
]

function isNavItemActive(locationPath: string, locationSearch: string, item: NavItem): boolean {
  const isReference = new URLSearchParams(locationSearch).get('section') === 'reference'
  if (item.id === 'reference') return locationPath === '/sms/automations' && isReference
  if (item.id === 'automations') {
    return locationPath.startsWith('/sms/automations') && !isReference
  }
  if (item.id === 'send') {
    return locationPath === '/sms/send' && !locationSearch.includes('mode=reserved')
  }
  if (item.id === 'reservations') {
    return (
      locationPath === '/sms/reservations' ||
      (locationPath === '/sms/send' && locationSearch.includes('mode=reserved'))
    )
  }
  return locationPath === item.path
}

function resolveActiveTabId(
  locationPath: string,
  locationSearch: string,
  activeTab?: SmsModuleNavActiveId,
): string | null {
  if (activeTab) {
    return activeTab
  }
  const match = SMS_MODULE_NAV_ITEMS.find((item) =>
    isNavItemActive(locationPath, locationSearch, item),
  )
  return match?.id ?? null
}

export type SmsModuleNavProps = {
  variant: 'pc' | 'mobile'
  activeTab?: SmsModuleNavActiveId
}

export function SmsModuleNav({ variant, activeTab }: SmsModuleNavProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const activeTabId = resolveActiveTabId(location.pathname, location.search, activeTab)

  const tabs: CustomerWorkspaceTabItem[] = SMS_MODULE_NAV_ITEMS.map((item) => ({
    id: item.id,
    label: item.label,
    onSelect: () => navigate(item.path),
  }))

  return (
    <nav
      className={`sms-module__index-tabs sms-module__index-tabs--${variant}`}
      aria-label="문자 발송 메뉴"
    >
      <CustomerWorkspaceTabs tabs={tabs} activeTabId={activeTabId} ariaLabel="문자 발송 업무 탭" />
    </nav>
  )
}