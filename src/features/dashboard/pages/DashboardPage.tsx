import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchInsurerManagersHealth, type InsurerManagersHealth } from '../../auth/authApi'
import { fetchTeamMembers } from '../../team/api/teamApi'
import { listVisibleNewsletterBoards } from '../../insurer-news/services/insurerNews.service'
import { mapNewsletterBoardsToMenuItems } from '../../insurer-news/utils/newsletterBoardMenuLinks'
import { useAuth } from '../../auth/AuthProvider'
import { isGaStaffReadOnlyUi } from '../../auth/roleGuards'
import {
  buildAppMenuForSession,
  type DynamicNewsletterBoardMenuItem,
  type GaTenantDashboardMenuEntry,
} from '../gaTenantMenu'
import {
  resolveHasActivePaidAccess,
} from '../../entitlements/featureEntitlementGuard'
import { useInsuranceBillingSummary } from '../../insurance-billing/hooks/useInsuranceBillingSummary'
import { useAdvisorConsultationLeadNewCount } from '../../public-advisor/hooks/useAdvisorConsultationLeadNewCount'
import { applyConsultationLeadMenuBadge } from '../../public-advisor/utils/applyConsultationLeadMenuBadge'
import useIsMobile from '../../../hooks/useIsMobile'
import WorkDashboard from '../work-dashboard/components/WorkDashboard'
import { DashboardMobileMenuSection } from '../work-dashboard/components/DashboardMobileMenuSection'
import { useWorkDashboardState } from '../work-dashboard/hooks/useWorkDashboardState'
import '../work-dashboard/work-dashboard.css'

type MenuEntry = GaTenantDashboardMenuEntry

function showInsurerManagerHealthBanner(role: string | undefined): boolean {
  return role === 'SUPER_ADMIN' || role === 'GA_ADMIN'
}

export function DashboardPage() {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const { user, logout, token } = useAuth()
  const role = user?.role
  const showStaffReadOnlyNote = isGaStaffReadOnlyUi(role)
  const showImHealth = showInsurerManagerHealthBanner(role)
  const [imHealthErr, setImHealthErr] = useState('')
  const [imHealth, setImHealth] = useState<InsurerManagersHealth | null>(null)
  const [teamMenuManageVisible, setTeamMenuManageVisible] = useState(false)
  const [dynamicNewsletterBoards, setDynamicNewsletterBoards] = useState<DynamicNewsletterBoardMenuItem[]>([])

  const { summary: billingSummary } = useInsuranceBillingSummary()
  const hasActivePaidAccess = resolveHasActivePaidAccess(user, billingSummary)
  const consultationLeadNewCount = useAdvisorConsultationLeadNewCount(token, role)
  const dash = useWorkDashboardState()

  const loadImHealth = useCallback(async () => {
    if (!showImHealth || !token?.trim()) {
      return
    }
    try {
      const data = await fetchInsurerManagersHealth(token)
      setImHealthErr('')
      setImHealth(data)
    } catch {
      setImHealthErr('원수사 담당자 정합성 상태를 확인하지 못했습니다.')
    }
  }, [showImHealth, token])

  useEffect(() => {
    queueMicrotask(() => {
      void loadImHealth()
    })
  }, [loadImHealth])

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
      if (role !== 'USER') {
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
          const oid = data.ownerId?.trim() ?? ''
          setTeamMenuManageVisible(Boolean(oid && oid === user.id))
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
  }, [token, user?.id, user?.teamId, role])

  useEffect(() => {
    let cancelled = false
    if (!token?.trim() || (role !== 'USER' && role !== 'GA_STAFF')) {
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
  }, [token, role])

  const menuItems = useMemo<MenuEntry[]>(() => {
    const base = buildAppMenuForSession(role, user?.gaCode, user?.gaName, {
      teamMenuManageVisible,
      dynamicNewsletterBoards,
      hasActivePaidAccess,
    })
    return applyConsultationLeadMenuBadge(base, consultationLeadNewCount)
  }, [
    role,
    user?.gaCode,
    user?.gaName,
    teamMenuManageVisible,
    dynamicNewsletterBoards,
    hasActivePaidAccess,
    consultationLeadNewCount,
  ])

  return (
    <main className="page dashboard-page dashboard-page--centered work-dashboard-page">
      {imHealthErr ? (
        <p className="status status--error" style={{ maxWidth: 420, margin: '0 auto 12px' }}>
          {imHealthErr}
        </p>
      ) : null}
      {!isMobile && imHealth && imHealth.broken > 0 ? (
        <div
          className="status status--error"
          role="alert"
          style={{ maxWidth: 420, margin: '0 auto 12px', padding: '12px 14px', textAlign: 'left' }}
        >
          <strong>담당자 데이터 정합성 오류</strong>
          <p style={{ margin: '8px 0 0', fontSize: 14 }}>
            원수사 담당자 {imHealth.total}명 중 {imHealth.broken}명에 company_id·분류·GA 불일치 등이
            있습니다. DB 복구 스크립트(<code>recover:insurer-managers</code>)와{' '}
            <code>audit-insurer-manager-company.sql</code>로 점검해 주세요.
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 13, opacity: 0.95 }}>
            null·무효 company_id: {imHealth.nullCompany}, FK 깨짐: {imHealth.fkBroken}, GA 불일치:{' '}
            {imHealth.gaMismatch}, 분류 불일치: {imHealth.invalidCategory}
          </p>
        </div>
      ) : null}

      <WorkDashboard
        variant={isMobile ? 'mobile' : 'pc'}
        loading={dash.loading}
        error={dash.error}
        summary={dash.summary}
        user={dash.user}
        billingSummary={dash.billingSummary}
        onRetry={() => void dash.reload()}
        onSmsBalanceClick={() => navigate('/sms/settings')}
      />

      {isMobile ? (
        <DashboardMobileMenuSection
          menuItems={menuItems}
          billingSummary={billingSummary}
          showStaffReadOnlyNote={showStaffReadOnlyNote}
          onLogout={() => {
            logout()
            navigate('/login', { replace: true })
          }}
        />
      ) : null}
    </main>
  )
}