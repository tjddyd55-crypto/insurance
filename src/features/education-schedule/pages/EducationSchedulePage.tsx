import { useCallback, useEffect, useState } from 'react'
import ResponsiveLayout from '../../../components/ResponsiveLayout'
import { useAuth } from '../../auth/AuthProvider'
import { seoulToday, shiftAnchor } from '../../schedule/domain/scheduleRange'
import {
  loadEducationMonth,
  removeEducationSchedule,
  saveEducationSchedule,
  type EducationMonth,
  type EducationSchedule,
  type ScheduleInput,
} from '../api/educationScheduleApi'
import { EducationScheduleEditDialog } from '../components/EducationScheduleDialogs'
import { EducationSchedulePrint } from '../components/EducationSchedulePrint'
import EducationScheduleMobileView from './education-schedule/EducationScheduleMobileView'
import EducationSchedulePCView from './education-schedule/EducationSchedulePCView'
import '../education-schedule.css'

export type EducationScheduleViewProps = {
  month: string
  scope: string
  scopeOptions: EducationMonth['readScopes'] | null
  data: EducationMonth | null
  error: string
  canCreate: boolean
  selectedDate: string
  onMonth: (offset: number) => void
  onToday: () => void
  onScope: (scope: string) => void
  onDate: (date: string) => void
  onSchedule: (item: EducationSchedule) => void
  onAdd: () => void
  onPrint: () => void
  onRefresh: () => void
  aiDialog: {
    token: string
    onClose: () => void
    onRegistered: (dates: string[]) => void
    onManual: () => void
  } | null
  onAi: () => void
  chatPanel: {
    token: string
    onRegistered: (dates: string[]) => void
  } | null
}

type MonthRequest = { key: string; data: EducationMonth | null; error: string }

export default function EducationSchedulePage() {
  const { token } = useAuth()
  const [selectedDate, setSelectedDate] = useState(seoulToday)
  const month = selectedDate.slice(0, 7)
  const [scope, setScope] = useState('')
  const [scopeOptions, setScopeOptions] = useState<EducationMonth['readScopes'] | null>(null)
  const [request, setRequest] = useState<MonthRequest>()
  const [revision, setRevision] = useState(0)
  const [edit, setEdit] = useState<{ date: string; item?: EducationSchedule }>()
  const [aiOpen, setAiOpen] = useState(false)
  const [printData, setPrintData] = useState<EducationMonth>()
  const [printError, setPrintError] = useState('')

  const key = JSON.stringify([month, scope, revision])
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    void loadEducationMonth(token, month, scope, controller.signal).then((data) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(data.schedules) || !Array.isArray(data.holidays)) {
        throw new Error('교육일정을 불러오지 못했습니다.')
      }
      setRequest({ key, data, error: '' })
      setScopeOptions(data.canSelectScope ? data.readScopes : null)
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      setRequest({ key, data: null, error: error instanceof Error ? error.message : '교육일정을 불러오지 못했습니다.' })
    })
    return () => controller.abort()
  }, [key, month, scope, token])

  const current = request?.key === key ? request : undefined
  const data = current?.data ?? null
  const canCreate = Boolean(data?.canCreate && (!data.canSelectScope || data.selectedScope))
  const refresh = () => {
    setPrintError('')
    setRevision((value) => value + 1)
  }
  const changeDate = (date: string) => {
    setPrintError('')
    setSelectedDate(date)
  }
  const refreshForDates = (dates: string[]) => {
    if (dates.length && !dates.some((date) => date.startsWith(month + '-'))) changeDate(dates[0])
    refresh()
  }
  const openAdd = (date = selectedDate) => setEdit({ date })
  const save = async (row: ScheduleInput, id?: string) => {
    if (!token) return
    const result = await saveEducationSchedule(token, scope, row, id)
    if (!result?.schedule?.id) throw new Error('교육일정을 저장하지 못했습니다.')
    refreshForDates([row.date])
  }
  const remove = async (id: string) => {
    if (!token) return
    const result = await removeEducationSchedule(token, id)
    if (result !== undefined) throw new Error('교육일정을 삭제하지 못했습니다.')
    refresh()
  }
  const closePrint = useCallback(() => setPrintData(undefined), [setPrintData])
  const printOverflow = useCallback(() => {
    setPrintData(undefined)
    setPrintError('이 달의 교육일정은 읽을 수 있는 글자 크기로 A4 한 장에 담기 어렵습니다.')
  }, [setPrintData, setPrintError])

  const viewProps: EducationScheduleViewProps = {
    month, scope, scopeOptions, data,
    error: current?.error || printError,
    canCreate, selectedDate,
    onMonth: (offset) => changeDate(shiftAnchor('month', selectedDate, offset)),
    onToday: () => changeDate(seoulToday()),
    onScope: (value) => {
      setPrintError('')
      setScope(value)
    },
    onDate: (date) => {
      changeDate(date)
      if (canCreate) openAdd(date)
    },
    onSchedule: (item) => setEdit({ date: item.date, item }),
    onAdd: () => openAdd(),
    onPrint: () => {
      setPrintError('')
      if (data) setPrintData(data)
    },
    onAi: () => setAiOpen(true),
    onRefresh: refresh,
    aiDialog: aiOpen && token ? {
      token,
      onClose: () => setAiOpen(false),
      onRegistered: refreshForDates,
      onManual: () => {
        setAiOpen(false)
        openAdd()
      },
    } : null,
    chatPanel: canCreate && token ? { token, onRegistered: refreshForDates } : null,
  }

  return (
    <>
      <ResponsiveLayout PC={EducationSchedulePCView} Mobile={EducationScheduleMobileView} viewProps={viewProps} />
      {edit && <EducationScheduleEditDialog {...edit} scopes={data?.readScopes ?? []} onClose={() => setEdit(undefined)} onSave={save} onDelete={remove} />}
      {printData && <EducationSchedulePrint data={printData} onDone={closePrint} onOverflow={printOverflow} />}
    </>
  )
}
