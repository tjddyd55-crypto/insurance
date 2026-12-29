import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { apiRequest } from '../../../../lib/apiClient'
import { useAuth } from '../../../auth/AuthProvider'
import { computeTotalsParts, faxAdminDay, filterFaxAdminRows } from './faxAdmin.utils'
import type { FaxAdminConfig, FaxAdminResponseData } from './faxAdmin.types'
import type { FaxAdminViewProps } from './faxAdminViewProps'

export function useFaxAdminState(): FaxAdminViewProps {
  const { token } = useAuth()
  const today = faxAdminDay(new Date())
  const [start, setStart] = useState(today.slice(0, 8) + '01')
  const [end, setEnd] = useState(today)
  const [gaId, setGaId] = useState('')
  const [term, setTerm] = useState('')
  const [message, setMessage] = useState('')
  const [data, setData] = useState<FaxAdminResponseData>()
  const [rev, setRev] = useState(0)

  useEffect(() => {
    let ignore = false
    if (token && start && end)
      apiRequest<FaxAdminResponseData>(
        '/api/admin/fax?start=' +
          start +
          '&end=' +
          end +
          (gaId.trim() ? '&gaId=' + encodeURIComponent(gaId.trim()) : ''),
        { token },
      )
        .then((result) => {
          if (!ignore) setData(result)
        })
        .catch(() => {
          if (!ignore) setMessage('조회 불가')
        })
    return () => {
      ignore = true
    }
  }, [token, start, end, gaId, rev])

  const cfg = data?.config

  const rows = useMemo(() => {
    if (!data) return []
    return filterFaxAdminRows(data.rows, term)
  }, [data, term])

  const totalsParts = useMemo(() => computeTotalsParts(rows), [rows])

  const onConfigChange = useCallback(
    (patch: Partial<FaxAdminConfig>) => {
      if (!data || !cfg) return
      setData({ ...data, config: { ...cfg, ...patch } })
    },
    [data, cfg],
  )

  const onRefresh = useCallback(() => setRev((r) => r + 1), [])

  const onSelectToday = useCallback(() => {
    setStart(today)
    setEnd(today)
  }, [today])

  const onSelectThisMonth = useCallback(() => {
    setStart(today.slice(0, 8) + '01')
    setEnd(today)
  }, [today])

  const onSelectLastMonth = useCallback(() => {
    const last = new Date(Date.parse(today.slice(0, 8) + '01') - 86400000)
    const lastDay = faxAdminDay(last)
    setStart(lastDay.slice(0, 8) + '01')
    setEnd(lastDay)
  }, [today])

  const onGaIdChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setGaId(e.target.value.replace(/\D/g, ''))
  }, [])

  const onTermChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setTerm(e.target.value)
  }, [])

  const onSave = useCallback(async () => {
    if (!cfg) return
    try {
      await apiRequest('/api/admin/fax', {
        token,
        method: 'PUT',
        body: JSON.stringify(cfg),
      })
      setMessage('설정을 저장했습니다.')
      setRev((r) => r + 1)
    } catch {
      setMessage('저장 실패 · 입력값을 확인해 주세요.')
    }
  }, [cfg, token])

  return {
    ready: Boolean(cfg && data),
    message,
    data,
    cfg,
    start,
    end,
    gaId,
    term,
    rows,
    totalsParts,
    onStartChange: setStart,
    onEndChange: setEnd,
    onGaIdChange,
    onTermChange,
    onRefresh,
    onSelectToday,
    onSelectThisMonth,
    onSelectLastMonth,
    onConfigChange,
    onSave,
  }
}