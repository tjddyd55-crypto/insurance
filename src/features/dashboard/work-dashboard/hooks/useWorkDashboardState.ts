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

  const load = useCallback(async () => {
    const request = ++sequence.current
    if (!scope.token?.trim() || !scope.id) return
    await fetchWorkDashboardSummary(scope.token).then(summary => {
      if (request === sequence.current) setResult({ scope, summary, loading: false, error: '' })
    }).catch((e: unknown) => {
      if (request !== sequence.current) return
      const error = e instanceof Error ? e.message : '업무 대시보드를 불러오지 못했습니다.'
      setResult({ scope, summary: null, loading: false, error })
    })
  }, [scope])

  const reload = useCallback(() => {
    if (!scope.token?.trim() || !scope.id) return Promise.resolve()
    setResult(previous => ({
      scope, loading: true, error: '', summary: previous?.scope === scope ? previous.summary : null,
    }))
    return load()
  }, [load, scope])
  useEffect(() => {
    void load()
    return () => { sequence.current += 1 }
  }, [load])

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
