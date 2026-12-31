import type { NavigateFunction } from 'react-router-dom'
import {
  notificationNavigateKind,
  parseFaxSendFailedCaseId,
} from '@insurance-shared/userNotificationCatalog.js'
import { openCustomerClaimWorkspace } from '../../customers/utils/customerClaimWorkspaceNavigation'
import { buildExternalCustomerNavigateTarget } from '../../customers/utils/customerRoutePaths'
import { parseSelectedCustomerId } from '../../customers/utils/customerWorkspaceNavigation'
import type { NotificationRow } from '../api/notificationApi'

export const NOTIFICATION_NAV_FROM = 'notification' as const

export type NotificationCustomerNavigationState = {
  from: typeof NOTIFICATION_NAV_FROM
  expandCustomerId: number
  customerName?: string
}

function resolveNotificationIsMobile(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  return window.matchMedia('(max-width: 768px) and (pointer: coarse)').matches
}

export function parseNotificationExpandCustomerId(state: unknown): number | null {
  const entry = state as NotificationCustomerNavigationState | null
  if (entry?.from !== NOTIFICATION_NAV_FROM) {
    return null
  }
  return parseSelectedCustomerId(String(entry.expandCustomerId ?? ''))
}

export function openNotificationNavigate(params: {
  notification: NotificationRow
  navigate: NavigateFunction
  isMobile?: boolean
}): boolean {
  const kind = notificationNavigateKind(params.notification.type)
  if (kind === 'consultation_lead') {
    const leadId = String(params.notification.referenceId ?? '').trim()
    if (!leadId) {
      return false
    }
    params.navigate(`/consultation-leads?lead=${encodeURIComponent(leadId)}`)
    return true
  }
  if (kind === 'claim_case') {
    const caseId = parseFaxSendFailedCaseId(params.notification.referenceId)
    if (caseId == null) {
      return false
    }
    params.navigate(`/insurance-claim/cases/${caseId}/detail`)
    return true
  }
  if (kind === 'profile') {
    params.navigate('/profile')
    return true
  }
  return openNotificationCustomerNavigate(params)
}

export function canNavigateFromNotification(row: NotificationRow): boolean {
  const kind = notificationNavigateKind(row.type)
  if (kind === 'consultation_lead') {
    return Boolean(String(row.referenceId ?? '').trim())
  }
  if (kind === 'claim_case') {
    return parseFaxSendFailedCaseId(row.referenceId) != null
  }
  if (kind === 'profile') {
    return true
  }
  return row.customerId != null && row.customerId > 0
}

export function openNotificationCustomerNavigate(params: {
  notification: NotificationRow
  navigate: NavigateFunction
  isMobile?: boolean
}): boolean {
  const customerId = params.notification.customerId
  if (customerId == null || customerId < 1) {
    return false
  }

  const isMobile = params.isMobile ?? resolveNotificationIsMobile()

  if (
    params.notification.type === 'claim_request_received' &&
    params.notification.claimRequestId != null
  ) {
    openCustomerClaimWorkspace({
      customerId,
      claimRequestId: params.notification.claimRequestId,
      customerName: params.notification.customerName ?? undefined,
      isMobile,
      navigate: params.navigate,
    })
    return true
  }

  const path = buildExternalCustomerNavigateTarget({
    customerId,
    isMobile,
  })
  const state: NotificationCustomerNavigationState = {
    from: NOTIFICATION_NAV_FROM,
    expandCustomerId: customerId,
    customerName: params.notification.customerName?.trim() || undefined,
  }
  params.navigate(path, { state })
  return true
}
