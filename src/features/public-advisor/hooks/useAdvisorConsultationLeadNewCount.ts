import { useEffect, useRef, useState } from 'react'
import { fetchAdvisorConsultationLeads } from '../api/advisorConsultationLeadsApi'
import { CONSULTATION_LEADS_REFRESH_EVENT } from '../utils/consultationLeadRefresh'

export function useAdvisorConsultationLeadNewCount(token: string | null | undefined, role: string | undefined) {
  const [newCount, setNewCount] = useState(0)
  const loadSeqRef = useRef(0)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      const seq = ++loadSeqRef.current
      if (!token?.trim() || role !== 'USER') {
        if (!cancelled && seq === loadSeqRef.current) setNewCount(0)
        return
      }
      try {
        const res = await fetchAdvisorConsultationLeads(token, 'all')
        if (cancelled || seq !== loadSeqRef.current) return
        setNewCount(res.newCount ?? res.counts?.new ?? 0)
      } catch {
        if (!cancelled && seq === loadSeqRef.current) setNewCount(0)
      }
    }

    void load()
    const onRefresh = () => {
      void load()
    }
    window.addEventListener(CONSULTATION_LEADS_REFRESH_EVENT, onRefresh)
    return () => {
      cancelled = true
      window.removeEventListener(CONSULTATION_LEADS_REFRESH_EVENT, onRefresh)
    }
  }, [token, role])

  return newCount
}