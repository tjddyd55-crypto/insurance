import {
  buildFeatureAccessContext,
  evaluateRouteFeatureAccess,
} from '../../../entitlements/featureEntitlementGuard'
import type { CheckoutSummary } from '../../../insurance-billing/api/insuranceBillingApi'

export type WorkDashboardCardKey =
  | 'todosToday'
  | 'scheduleToday'
  | 'claimRequestsNew'
  | 'unreadNewsletters'
  | 'customerStats'
  | 'quickActions'
  | 'schedulePanels'
  | 'claimPanels'
  | 'customerAlerts'
  | 'insurerNews'
  | 'gaNotices'
  | 'customerAppSms'
  | 'consultations'

type UserLike = {
  role?: string | null
  gaCode?: string | null
  gaName?: string | null
}

export function defaultSectionFlagsForRole(role: string | undefined): Record<string, boolean> {
  const r = String(role ?? '').trim()
  if (r === 'USER') {
    return {
      statusCards: true,
      quickActions: true,
      customerStats: true,
      schedulePanels: true,
      claimPanels: true,
      customerAlerts: true,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: true,
      consultations: true,
    }
  }
  if (r === 'GA_STAFF') {
    return {
      statusCards: false,
      quickActions: false,
      customerStats: false,
      schedulePanels: true,
      claimPanels: false,
      customerAlerts: false,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: false,
      consultations: false,
    }
  }
  if (r === 'GA_ADMIN' || r === 'SUPER_ADMIN') {
    return {
      statusCards: false,
      quickActions: false,
      customerStats: false,
      schedulePanels: false,
      claimPanels: false,
      customerAlerts: false,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: false,
      consultations: false,
    }
  }
  return {}
}

export function canNavigateWorkDashboardPath(
  path: string,
  user: UserLike | null | undefined,
  billingSummary?: CheckoutSummary | null,
): boolean {
  const ctx = buildFeatureAccessContext(user, billingSummary)
  const { verdict } = evaluateRouteFeatureAccess(path.split('?')[0] ?? path, ctx)
  if (!verdict) {
    return true
  }
  return verdict.allowed
}

export function isWorkDashboardCardNavigable(
  key: WorkDashboardCardKey,
  path: string,
  user: UserLike | null | undefined,
  billingSummary?: CheckoutSummary | null,
): boolean {
  const role = user?.role ?? undefined
  if (!defaultSectionFlagsForRole(role)[mapCardToSectionFlag(key)]) {
    return false
  }
  return canNavigateWorkDashboardPath(path, user, billingSummary)
}

function mapCardToSectionFlag(key: WorkDashboardCardKey): string {
  switch (key) {
    case 'todosToday':
    case 'scheduleToday':
    case 'claimRequestsNew':
    case 'unreadNewsletters':
      return 'statusCards'
    case 'customerStats':
      return 'customerStats'
    case 'quickActions':
      return 'quickActions'
    case 'schedulePanels':
      return 'schedulePanels'
    case 'claimPanels':
      return 'claimPanels'
    case 'customerAlerts':
      return 'customerAlerts'
    case 'insurerNews':
      return 'insurerNews'
    case 'gaNotices':
      return 'gaNotices'
    case 'customerAppSms':
      return 'customerAppSms'
    case 'consultations':
      return 'consultations'
    default:
      return ''
  }
}