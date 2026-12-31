import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { dispatchNotificationRefresh } from '../../notification/notificationRefreshDispatch'
import {
  deleteAdvisorConsultationLead,
  fetchAdvisorConsultationLead,
  fetchAdvisorConsultationLeads,
  normalizeConsultationLeadStatus,
  patchAdvisorConsultationLead,
  type AdvisorConsultationLead,
  type AdvisorConsultationLeadCounts,
  type AdvisorConsultationLeadListFilter,
  type AdvisorConsultationLeadStatus,
} from '../api/advisorConsultationLeadsApi'
import { formatKrPhoneNumberForDisplay } from '../utils/formatKrPhoneNumber'
import { dispatchConsultationLeadsRefresh } from '../utils/consultationLeadRefresh'

export function formatConsultationLeadDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })
}

export function consultationLeadMessagePreview(message: string, max = 48): string {
  const s = message.trim()
  if (s.length <= max) return s
  return `${s.slice(0, max - 1)}…`
}

function adjustCountsAfterStatusChange(
  prev: AdvisorConsultationLeadCounts,
  from: AdvisorConsultationLeadStatus,
  to: AdvisorConsultationLeadStatus,
): AdvisorConsultationLeadCounts {
  if (from === to) return prev
  const next = { ...prev }
  if (from === 'new') next.new = Math.max(0, next.new - 1)
  if (from === 'checked') next.checked = Math.max(0, next.checked - 1)
  if (to === 'new') next.new += 1
  if (to === 'checked') next.checked += 1
  return next
}

function adjustCountsAfterDelete(
  prev: AdvisorConsultationLeadCounts,
  status: AdvisorConsultationLeadStatus,
): AdvisorConsultationLeadCounts {
  const next = {
    all: Math.max(0, prev.all - 1),
    new: prev.new,
    checked: prev.checked,
  }
  if (status === 'new') next.new = Math.max(0, next.new - 1)
  else next.checked = Math.max(0, next.checked - 1)
  return next
}

type UseConsultationLeadsStateOptions = {
  token: string | null | undefined
}

export function useConsultationLeadsState({ token }: UseConsultationLeadsStateOptions) {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('lead')?.trim() ?? ''

  const [statusFilter, setStatusFilter] = useState<AdvisorConsultationLeadListFilter>('all')
  const [items, setItems] = useState<AdvisorConsultationLead[]>([])
  const [counts, setCounts] = useState<AdvisorConsultationLeadCounts>({ all: 0, new: 0, checked: 0 })
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [actionError, setActionError] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [detail, setDetail] = useState<AdvisorConsultationLead | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [patching, setPatching] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    status: AdvisorConsultationLeadStatus
  } | null>(null)

  const listRequestIdRef = useRef(0)
  const detailRequestIdRef = useRef(0)
  const selectedIdRef = useRef(selectedId)
  const detailLocalMutationAtByLeadRef = useRef<Record<string, number>>({})
  const itemsRef = useRef(items)
  const loadListRef = useRef<(opts?: { silent?: boolean }) => Promise<void>>(async () => {})

  selectedIdRef.current = selectedId
  itemsRef.current = items

  const loadList = useCallback(async (opts?: { silent?: boolean }) => {
    if (!token) return
    const requestId = ++listRequestIdRef.current
    if (!opts?.silent) {
      setLoading(true)
    }
    setListError('')
    try {
      const res = await fetchAdvisorConsultationLeads(token, statusFilter)
      if (listRequestIdRef.current !== requestId) return
      setItems(res.items)
      setCounts(res.counts)
    } catch {
      if (listRequestIdRef.current !== requestId) return
      setListError('상담 신청 목록을 불러오지 못했습니다.')
    } finally {
      if (listRequestIdRef.current === requestId) {
        setLoading(false)
      }
    }
  }, [token, statusFilter])

  loadListRef.current = loadList

  useEffect(() => {
    void loadList()
  }, [loadList])

  useEffect(() => {
    if (!token || !selectedId) {
      detailRequestIdRef.current += 1
      setDetail(null)
      setDetailLoading(false)
      setDetailError('')
      return
    }

    const requestId = ++detailRequestIdRef.current
    const leadIdForRequest = selectedId
    const fetchStartedAt = Date.now()
    setDetail(null)
    setDetailLoading(true)
    setDetailError('')

    void fetchAdvisorConsultationLead(token, leadIdForRequest)
      .then((res) => {
        if (detailRequestIdRef.current !== requestId) return
        if ((detailLocalMutationAtByLeadRef.current[leadIdForRequest] ?? 0) > fetchStartedAt) return
        setDetail(res.item)
      })
      .catch(() => {
        if (detailRequestIdRef.current !== requestId) return
        setDetail(null)
        setDetailError('상담 신청 상세를 불러오지 못했습니다.')
      })
      .finally(() => {
        if (detailRequestIdRef.current === requestId) {
          setDetailLoading(false)
        }
      })
  }, [token, selectedId])

  const deleteConfirmVisible =
    deleteConfirmOpen && pendingDelete != null && selectedId === pendingDelete.id

  useEffect(() => {
    if (!pendingDelete) return
    if (selectedId !== pendingDelete.id) {
      setDeleteConfirmOpen(false)
      setDeleteError('')
      setPendingDelete(null)
    }
  }, [selectedId, pendingDelete])

  const selectLead = useCallback(
    (id: string) => {
      setActionError('')
      setDetailError('')
      const next = new URLSearchParams(searchParams)
      next.set('lead', id)
      setSearchParams(next, { replace: false })
    },
    [searchParams, setSearchParams],
  )

  const clearLeadSelection = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('lead')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const applyLeadUpdate = useCallback(
    (updated: AdvisorConsultationLead, fromStatus?: AdvisorConsultationLeadStatus) => {
      listRequestIdRef.current += 1
      if (selectedIdRef.current === updated.id) {
        detailLocalMutationAtByLeadRef.current[updated.id] = Date.now()
        setDetail(updated)
      }
      const existing = itemsRef.current.find((row) => row.id === updated.id)
      const from =
        fromStatus ??
        normalizeConsultationLeadStatus(existing?.status ?? updated.status)
      const to = normalizeConsultationLeadStatus(updated.status)
      setCounts((prev) => adjustCountsAfterStatusChange(prev, from, to))
      setItems((prev) => {
        const mapped = prev.map((row) => (row.id === updated.id ? updated : row))
        const filter = normalizeConsultationLeadStatus(updated.status)
        if (statusFilter === 'new' && filter !== 'new') {
          return mapped.filter((row) => row.id !== updated.id)
        }
        if (statusFilter === 'checked' && filter !== 'checked') {
          return mapped.filter((row) => row.id !== updated.id)
        }
        return mapped
      })
      dispatchConsultationLeadsRefresh()
      dispatchNotificationRefresh()
      void loadListRef.current({ silent: true })
    },
    [statusFilter],
  )

  const toggleConfirmStatus = useCallback(async () => {
    if (!token || !detail || patching || deleting) return
    const leadId = detail.id
    const previousStatus = normalizeConsultationLeadStatus(detail.status)
    const nextStatus: AdvisorConsultationLeadStatus = previousStatus === 'new' ? 'checked' : 'new'
    setPatching(true)
    setActionError('')
    try {
      const res = await patchAdvisorConsultationLead(token, leadId, { status: nextStatus })
      applyLeadUpdate(res.item, previousStatus)
    } catch {
      if (selectedIdRef.current === leadId) {
        setActionError('상태 변경에 실패했습니다.')
      }
    } finally {
      setPatching(false)
    }
  }, [token, detail, patching, deleting, applyLeadUpdate])

  const requestDelete = useCallback(() => {
    if (patching || !detail) return
    setActionError('')
    setDeleteError('')
    setPendingDelete({
      id: detail.id,
      status: normalizeConsultationLeadStatus(detail.status),
    })
    setDeleteConfirmOpen(true)
  }, [patching, detail])

  const cancelDelete = useCallback(() => {
    if (deleting) return
    setDeleteConfirmOpen(false)
    setDeleteError('')
    setPendingDelete(null)
  }, [deleting])

  const confirmDelete = useCallback(async () => {
    if (!token || !pendingDelete || deleting || patching) return
    if (selectedId !== pendingDelete.id) {
      setDeleteConfirmOpen(false)
      setDeleteError('')
      setPendingDelete(null)
      return
    }
    const deletedId = pendingDelete.id
    const deletedStatus = pendingDelete.status
    setDeleting(true)
    setActionError('')
    setDeleteError('')
    try {
      await deleteAdvisorConsultationLead(token, deletedId)
      setDeleteConfirmOpen(false)
      setPendingDelete(null)

      const remaining = items.filter((row) => row.id !== deletedId)
      const shouldMoveSelection = selectedId === deletedId
      const nextFocusId = shouldMoveSelection ? (remaining[0]?.id ?? null) : null

      setDetail(null)
      setItems(remaining)
      setCounts((prev) => adjustCountsAfterDelete(prev, deletedStatus))

      if (shouldMoveSelection) {
        if (nextFocusId) selectLead(nextFocusId)
        else clearLeadSelection()
      }

      listRequestIdRef.current += 1
      dispatchConsultationLeadsRefresh()
      dispatchNotificationRefresh()
      void loadListRef.current({ silent: true })
    } catch {
      setDeleteError('삭제에 실패했습니다.')
    } finally {
      setDeleting(false)
    }
  }, [
    token,
    pendingDelete,
    deleting,
    items,
    selectedId,
    selectLead,
    clearLeadSelection,
    patching,
  ])

  const changeStatusFilter = useCallback((filter: AdvisorConsultationLeadListFilter) => {
    if (filter === statusFilter) return
    listRequestIdRef.current += 1
    setStatusFilter(filter)
    setActionError('')
  }, [statusFilter])

  const phoneDisplay = useMemo(
    () => formatKrPhoneNumberForDisplay(detail?.phoneDisplay || detail?.phoneNormalized || ''),
    [detail],
  )

  const confirmToggleLabel =
    detail && normalizeConsultationLeadStatus(detail.status) === 'new' ? '확인' : '미확인으로 변경'

  const detailVisible = detail && selectedId === detail.id && !detailLoading

  return {
    selectedId,
    statusFilter,
    items,
    counts,
    loading,
    listError,
    detailError,
    actionError,
    deleteError,
    detail: detailVisible ? detail : null,
    detailLoading,
    patching,
    deleting,
    deleteConfirmOpen: deleteConfirmVisible,
    phoneDisplay,
    confirmToggleLabel,
    selectLead,
    changeStatusFilter,
    toggleConfirmStatus,
    requestDelete,
    cancelDelete,
    confirmDelete,
  }
}