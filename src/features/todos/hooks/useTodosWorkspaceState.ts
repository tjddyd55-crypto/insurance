import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../../lib/apiClient'
import useIsMobile from '../../../hooks/useIsMobile'
import { useAuth } from '../../auth/AuthProvider'
import type { TodoCreatePrefill } from '../components/TodoEditorDialog'
import type { TodoDto } from '../domain/todoTypes'
import { completeTodo, listTodos, reopenTodo } from '../api/todosApi'
import { currentSeoulWeekStart, useWeeklyTodos } from './useWeeklyTodos'
import { getCalendarMonthRange, shiftCalendarMonth } from '../domain/todoCalendar'
import {
  readTodosViewMode,
  writeTodosViewMode,
  type TodosViewMode,
} from '../storage/todosUiStorage'
import { formatSeoulYmd } from '../utils/formatSeoulYmd'
import { buildRelatedEntityHref } from '../utils/relatedEntityNavigate'
import { sortTodosNewestActivityFirst } from '../utils/sortTodosByRecentActivity'

export type TodoQuickFilter =
  | 'all'
  | 'today'
  | 'tomorrow'
  | 'week'
  | 'open'
  | 'completed'
  | 'overdue'
export type TodoRelatedFilter = 'any' | 'yes' | 'no'

export function useTodosWorkspaceState() {
  const { token, user } = useAuth()
  const gaId = user?.gaId != null && Number.isFinite(Number(user.gaId)) ? Number(user.gaId) : null
  const navigate = useNavigate()
  const isMobile = useIsMobile()

  const [searchParams, setSearchParams] = useSearchParams()
  const quickFromUrl = searchParams.get('quick')
  const statusFromUrl = searchParams.get('status')?.trim().toLowerCase() ?? ''
  const initialQuick: TodoQuickFilter =
    quickFromUrl === 'today' ||
    quickFromUrl === 'tomorrow' ||
    quickFromUrl === 'week' ||
    quickFromUrl === 'completed' ||
    quickFromUrl === 'overdue'
      ? quickFromUrl
      : 'open'
  const [quick, setQuick] = useState<TodoQuickFilter>(initialQuick)
  const [relatedFilter, setRelatedFilter] = useState<TodoRelatedFilter>('any')
  const [sourceFilter, setSourceFilter] = useState<string>('all')
  const [viewMode, setViewModeState] = useState<TodosViewMode>('list')
  const [calendarMonth, setCalendarMonth] = useState(() => formatSeoulYmd(new Date()).slice(0, 7))

  const [loading, setLoading] = useState(false)
  const [calendarLoading, setCalendarLoading] = useState(false)
  const [error, setError] = useState('')
  const [todos, setTodos] = useState<TodoDto[]>([])
  const [calendarTodos, setCalendarTodos] = useState<TodoDto[]>([])
  const currentWeekStart = useMemo(() => currentSeoulWeekStart(), [])
  /** 왼쪽 주간 할 일이 보고 있는 주. 오른쪽 전체 목록과는 무관 */
  const [weekStart, setWeekStart] = useState(currentWeekStart)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorSession, setEditorSession] = useState(0)
  const [editingTodo, setEditingTodo] = useState<TodoDto | null>(null)
  const [editorPrefill, setEditorPrefill] = useState<TodoCreatePrefill | null>(null)

  useEffect(() => {
    if (user?.id) setViewModeState(readTodosViewMode(String(user.id)))
  }, [user?.id])

  const setViewMode = useCallback((mode: TodosViewMode) => {
    setViewModeState(mode)
    if (user?.id) writeTodosViewMode(String(user.id), mode)
  }, [user?.id])

  const listParams = useMemo(() => {
    const ps: Parameters<typeof listTodos>[1] = {}
    if (statusFromUrl === 'pending') {
      ps.status = 'pending'
    } else if (quick === 'open') {
      ps.bucket = 'open'
    }
    if (quick === 'completed') ps.status = 'completed'
    if (quick === 'today') ps.due = 'today'
    if (quick === 'tomorrow') ps.due = 'tomorrow'
    if (quick === 'week') ps.due = 'week'
    if (quick === 'overdue') ps.overdue = 'true'
    if (relatedFilter === 'yes') ps.hasRelated = 'yes'
    if (relatedFilter === 'no') ps.hasRelated = 'no'
    if (sourceFilter !== 'all') ps.sourceType = sourceFilter
    return ps
  }, [quick, relatedFilter, sourceFilter, statusFromUrl])

  const load = useCallback(async () => {
    if (!token?.trim()) {
      setTodos([])
      return
    }
    setLoading(true)
    setError('')
    try {
      const rows = await listTodos(token, listParams)
      setTodos(sortTodosNewestActivityFirst(rows))
    } catch (e) {
      const msg = e instanceof Error ? e.message : '목록을 불러오지 못했습니다.'
      setError(msg)
      setTodos([])
    } finally {
      setLoading(false)
    }
  }, [token, listParams])

  const calendarParams = useMemo(() => {
    const range = getCalendarMonthRange(calendarMonth)
    const ps: Parameters<typeof listTodos>[1] = {
      dueFrom: range.from,
      dueTo: range.to,
    }
    if (relatedFilter === 'yes') ps.hasRelated = 'yes'
    if (relatedFilter === 'no') ps.hasRelated = 'no'
    if (sourceFilter !== 'all') ps.sourceType = sourceFilter
    return ps
  }, [calendarMonth, relatedFilter, sourceFilter])

  const loadCalendar = useCallback(async () => {
    if (!token?.trim()) {
      setCalendarTodos([])
      return
    }
    setCalendarLoading(true)
    setError('')
    try {
      setCalendarTodos(await listTodos(token, calendarParams))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '달력 일정을 불러오지 못했습니다.')
      setCalendarTodos([])
    } finally {
      setCalendarLoading(false)
    }
  }, [calendarParams, token])

  useEffect(() => {
    void load()
  }, [load])

  // 주간 할 일: 공통 훅(일정 주간 보기와 같은 데이터·정책)
  const weekly = useWeeklyTodos({
    token,
    weekStart,
    enabled: !isMobile,
    onError: setError,
    onSaved: (saved) =>
      setTodos((prev) => {
        if (prev.some((t) => t.id === saved.id)) return prev.map((t) => (t.id === saved.id ? saved : t))
        void load() // 주간 입력으로 새로 생긴 할 일: 전체 할 일 다시 불러오기
        return prev
      }),
  })
  const loadWeekly = weekly.reload
  const weeklyTodos = weekly.todos
  const weeklyLoading = weekly.loading
  const weeklyBusyId = weekly.busyId
  const setFocus = weekly.setFocus
  /** 드롭·'이번 주로': 보고 있는 주로 직접 지정 */
  const addToWeek = useCallback((row: TodoDto) => setFocus(row, weekStart), [setFocus, weekStart])
  const removeFromWeek = useCallback((row: TodoDto) => setFocus(row, null), [setFocus])
  const createWeekly = weekly.create
  const moveToWeek = useCallback((row: TodoDto, target: string) => setFocus(row, target), [setFocus])

  useEffect(() => {
    if (viewMode === 'calendar') void loadCalendar()
  }, [loadCalendar, viewMode])

  /** dueDate 는 할 일 달력에서 누른 날. 없으면 작성 창이 오늘(KST)로 채운다. */
  const openCreateBlank = (dueDate?: string) => {
    setEditingTodo(null)
    setEditorPrefill({
      sourceType: 'manual',
      description: '',
      dueDate: dueDate ?? null,
    })
    setEditorSession((k) => k + 1)
    setEditorOpen(true)
  }

  // 일정 관리 '새 항목 추가 → ONE FC 할 일' 진입: /todos?new=1&due=YYYY-MM-DD → 기존 작성 창을 그대로 연다(한 번만).
  const newParam = searchParams.get('new')
  const dueParam = searchParams.get('due') ?? ''
  useEffect(() => {
    if (newParam !== '1') return
    openCreateBlank(/^\d{4}-\d{2}-\d{2}$/.test(dueParam) ? dueParam : undefined)
    const next = new URLSearchParams(searchParams)
    next.delete('new')
    next.delete('due')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newParam])

  const openEdit = (row: TodoDto) => {
    setEditingTodo(row)
    setEditorPrefill(null)
    setEditorSession((k) => k + 1)
    setEditorOpen(true)
  }

  const toggleDone = async (row: TodoDto) => {
    if (!token?.trim()) return
    setError('')
    try {
      let nextRow: TodoDto
      if (row.status === 'completed') {
        nextRow = await reopenTodo(token, row.id)
      } else if (row.status === 'pending') {
        nextRow = await completeTodo(token, row.id)
      } else {
        return
      }
      setTodos((prev) => sortTodosNewestActivityFirst(prev.map((t) => (t.id === nextRow.id ? nextRow : t))))
      await load()
      if (!isMobile) await loadWeekly()
      if (viewMode === 'calendar') await loadCalendar()
    } catch (e) {
      const msg =
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : '상태 변경에 실패했습니다.'
      setError(msg)
    }
  }

  const onRelatedNavigate = useCallback(
    (row: TodoDto) => {
      const href = buildRelatedEntityHref(row.relatedEntityType, row.relatedEntityId, {
        isMobile,
      })
      if (href) {
        const customerName = row.customerName?.trim()
        navigate(href, {
          replace: false,
          state: customerName ? { customerName } : undefined,
        })
        return true
      }
      return false
    },
    [isMobile, navigate],
  )

  return {
    token: token ?? '',
    gaId,
    todos,
    calendarTodos,
    loading,
    calendarLoading,
    error,
    quickFilter: quick,
    setQuickFilter: setQuick,
    relatedFilter,
    setRelatedFilter,
    sourceFilter,
    setSourceFilter,
    viewMode,
    setViewMode,
    calendarMonth,
    showPreviousMonth: () => setCalendarMonth((month) => shiftCalendarMonth(month, -1)),
    showNextMonth: () => setCalendarMonth((month) => shiftCalendarMonth(month, 1)),
    showCurrentMonth: () => setCalendarMonth(formatSeoulYmd(new Date()).slice(0, 7)),
    reload: async () => {
      await load()
      if (!isMobile) await loadWeekly()
    },
    weekStart,
    currentWeekStart,
    setWeekStart,
    moveToWeek,
    createWeekly,
    weeklyTodos,
    weeklyLoading,
    weeklyBusyId,
    addToWeek,
    removeFromWeek,
    reloadCalendar: loadCalendar,
    editorOpen,
    setEditorOpen,
    editorSession,
    editingTodo,
    editorPrefill,
    openCreateBlank,
    openEdit,
    toggleDone,
    onRelatedNavigate,
  }
}
