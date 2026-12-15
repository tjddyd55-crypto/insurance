import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../../auth/AuthProvider'
import { useInsuranceBillingSummary } from '../../../insurance-billing/hooks/useInsuranceBillingSummary'
import { fetchWorkDashboardSummary, type WorkDashboardSummary } from '../api/workDashboardApi'

export function useWorkDashboardState() {
  const { token, user } = useAuth()
  const { summary: billingSummary } = useInsuranceBillingSummary()
  const [loading, setLoading] = useState(true)
  const [summary, setSummary] = useState<WorkDashboardSummary | null>(null)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    if (!token?.trim()) {
      setSummary(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await fetchWorkDashboardSummary(token)
      setSummary(data)
    } catch (e) {
      setSummary(null)
      setError(e instanceof Error ? e.message : '업무 대시보드를 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void reload()
  }, [reload])

  return {
    user,
    billingSummary,
    loading,
    error,
    summary,
    reload,
  }
}