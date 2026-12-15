import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ResponsiveLayout from '../../../components/ResponsiveLayout'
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
import { resolveHasActivePaidAccess } from '../../entitlements/featureEntitlementGuard'
import { useInsuranceBillingSummary } from '../../insurance-billing/hooks/useInsuranceBillingSummary'
import { useAdvisorConsultationLeadNewCount } from '../../public-advisor/hooks/useAdvisorConsultationLeadNewCount'
import { applyConsultationLeadMenuBadge } from '../../public-advisor/utils/applyConsultationLeadMenuBadge'
import { useWorkDashboardState } from '../work-dashboard/hooks/useWorkDashboardState'
import DashboardPCView from './dashboard/DashboardPCView'
import DashboardMobileView from './dashboard/DashboardMobileView'
import type { DashboardPageViewProps } from './dashboard/dashboardPageViewProps'
import '../work-dashboard/work-dashboard.css'

function showInsurerManagerHealthBanner(role: string | undefined): boolean {
  return role === 'SUPER_ADMIN' || role === 'GA_ADMIN'
}

export function DashboardPage() {
  const navigate = useNavigate()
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

  const menuItems = useMemo<GaTenantDashboardMenuEntry[]>(() => {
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

  const viewProps = useMemo<DashboardPageViewProps>(
    () => ({
      imHealthErr,
      imHealth,
      showImHealth,
      menuItems,
      billingSummary,
      showStaffReadOnlyNote,
      dashLoading: dash.loading,
      dashError: dash.error,
      dashSummary: dash.summary,
      dashUser: dash.user,
      user,
      onRetry: () => void dash.reload(),
      onSmsBalanceClick: () => navigate('/sms/settings'),
      onLogout: () => {
        logout()
        navigate('/login', { replace: true })
      },
    }),
    [
      imHealthErr,
      imHealth,
      showImHealth,
      menuItems,
      billingSummary,
      showStaffReadOnlyNote,
      dash.loading,
      dash.error,
      dash.summary,
      dash.user,
      user,
      dash.reload,
      navigate,
      logout,
    ],
  )

  return <ResponsiveLayout PC={DashboardPCView} Mobile={DashboardMobileView} viewProps={viewProps} />
}