import WorkDashboard from '../../work-dashboard/components/WorkDashboard'
import { DashboardMobileMenuSection } from '../../work-dashboard/components/DashboardMobileMenuSection'
import type { DashboardPageViewProps } from './dashboardPageViewProps'

export default function DashboardMobileView({
  imHealthErr,
  dashLoading,
  dashError,
  dashSummary,
  dashUser,
  user,
  billingSummary,
  menuItems,
  showStaffReadOnlyNote,
  onRetry,
  onSmsBalanceClick,
  onLogout,
}: DashboardPageViewProps) {
  return (
    <main className="page dashboard-page dashboard-page--centered work-dashboard-page work-dashboard-page--mobile">
      {imHealthErr ? (
        <p className="status status--error" style={{ maxWidth: 420, margin: '0 auto 12px' }}>
          {imHealthErr}
        </p>
      ) : null}

      <WorkDashboard
        variant="mobile"
        loading={dashLoading}
        error={dashError}
        summary={dashSummary}
        user={dashUser ?? user}
        billingSummary={billingSummary}
        onRetry={onRetry}
        onSmsBalanceClick={onSmsBalanceClick}
      />

      <DashboardMobileMenuSection
        menuItems={menuItems}
        billingSummary={billingSummary}
        showStaffReadOnlyNote={showStaffReadOnlyNote}
        onLogout={onLogout}
      />
    </main>
  )
}