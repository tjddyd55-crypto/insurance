import type { InsurerManagersHealth } from '../../../auth/authApi'
import type { CheckoutSummary } from '../../../insurance-billing/api/insuranceBillingApi'
import type { GaTenantDashboardMenuEntry } from '../../gaTenantMenu'
import type { WorkDashboardSummary } from '../../work-dashboard/api/workDashboardApi'

export type DashboardPageViewProps = {
  imHealthErr: string
  imHealth: InsurerManagersHealth | null
  showImHealth: boolean
  menuItems: GaTenantDashboardMenuEntry[]
  billingSummary: CheckoutSummary | null | undefined
  showStaffReadOnlyNote: boolean
  dashLoading: boolean
  dashError: string
  dashSummary: WorkDashboardSummary | null
  dashUser: { role?: string | null; gaCode?: string | null; gaName?: string | null; name?: string | null } | null | undefined
  user: { role?: string | null; gaCode?: string | null; gaName?: string | null; name?: string | null; id?: string } | null | undefined
  onRetry: () => void
  onSmsBalanceClick: () => void
  onLogout: () => void
}