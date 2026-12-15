import WorkDashboard from '../../work-dashboard/components/WorkDashboard'
import type { DashboardPageViewProps } from './dashboardPageViewProps'

export default function DashboardPCView({
  imHealthErr,
  imHealth,
  showImHealth,
  dashLoading,
  dashError,
  dashSummary,
  dashUser,
  user,
  billingSummary,
  onRetry,
  onSmsBalanceClick,
}: DashboardPageViewProps) {
  return (
    <main className="page dashboard-page dashboard-page--centered work-dashboard-page work-dashboard-page--pc">
      {imHealthErr ? (
        <p className="status status--error" style={{ maxWidth: 420, margin: '0 auto 12px' }}>
          {imHealthErr}
        </p>
      ) : null}
      {showImHealth && imHealth && imHealth.broken > 0 ? (
        <div
          className="status status--error"
          role="alert"
          style={{ maxWidth: 420, margin: '0 auto 12px', padding: '12px 14px', textAlign: 'left' }}
        >
          <strong>담당자 데이터 정합성 오류</strong>
          <p style={{ margin: '8px 0 0', fontSize: 14 }}>
            원수사 담당자 {imHealth.total}명 중 {imHealth.broken}명에 company_id·분류·GA 불일치 등이 있습니다. DB 복구
            스크립트(<code>recover:insurer-managers</code>)와 <code>audit-insurer-manager-company.sql</code>로 점검해 주세요.
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 13, opacity: 0.95 }}>
            null·무효 company_id: {imHealth.nullCompany}, FK 깨짐: {imHealth.fkBroken}, GA 불일치: {imHealth.gaMismatch},
            분류 불일치: {imHealth.invalidCategory}
          </p>
        </div>
      ) : null}

      <WorkDashboard
        variant="pc"
        loading={dashLoading}
        error={dashError}
        summary={dashSummary}
        user={dashUser ?? user}
        billingSummary={billingSummary}
        onRetry={onRetry}
        onSmsBalanceClick={onSmsBalanceClick}
      />
    </main>
  )
}