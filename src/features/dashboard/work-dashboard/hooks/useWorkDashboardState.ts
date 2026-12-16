import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../../auth/AuthProvider'
import { useInsuranceBillingSummary } from '../../../insurance-billing/hooks/useInsuranceBillingSummary'
import { fetchWorkDashboardSummary, type WorkDashboardSummary } from '../api/workDashboardApi'

export function useWorkDashboardState() {
  const { token, user } = useAuth()
  const { summary: billingSummary } = useInsuranceBillingSummary()
  const scope = useMemo(() => ({
    token, id: user?.id, ga: user?.gaId, role: user?.role, team: user?.teamId, company: user?.companyId,
  }), [token, user?.id, user?.gaId, user?.role, user?.teamId, user?.companyId])
  const sequence = useRef(0)
  const [result, setResult] = useState<{
    scope: typeof scope
    summary: WorkDashboardSummary | null
    loading: boolean
    error: string
  } | null>(null)

  const reload = useCallback(async () => {
    const request = ++sequence.current
    if (!scope.token?.trim() || !scope.id) return
    setResult(previous => ({
      scope, loading: true, error: '', summary: previous?.scope === scope ? previous.summary : null,
    }))
    try {
      const summary = await fetchWorkDashboardSummary(scope.token)
      if (request === sequence.current) setResult({ scope, summary, loading: false, error: '' })
    } catch (e) {
      if (request !== sequence.current) return
      const error = e instanceof Error ? e.message : '업무 대시보드를 불러오지 못했습니다.'
      setResult({ scope, summary: null, loading: false, error })
    }
  }, [scope])

  useEffect(() => {
    void reload()
    return () => { sequence.current += 1 }
  }, [reload])

  const current = result?.scope === scope ? result : null
  return {
    user,
    billingSummary,
    loading: current?.loading ?? Boolean(scope.token?.trim() && scope.id),
    error: current?.error ?? '',
    summary: current?.summary ?? null,
    reload,
  }
}
