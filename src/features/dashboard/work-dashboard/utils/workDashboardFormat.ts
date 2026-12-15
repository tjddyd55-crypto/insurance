export function formatCount(value: number | null | undefined, unit: string): string {
  if (value == null || !Number.isFinite(value)) {
    return '-'
  }
  return `${value.toLocaleString('ko-KR')}${unit ? ` ${unit}` : ''}`
}

export function readSectionData<T>(sections: Record<string, { status: string; data?: unknown }> | undefined, key: string): T | null {
  const row = sections?.[key]
  if (!row || row.status !== 'ok' || row.data == null) {
    return null
  }
  return row.data as T
}

export function scheduleItemTimeLabel(startAt: string, allDay: boolean): string {
  if (allDay) {
    return '종일'
  }
  const text = String(startAt ?? '')
  if (text.length >= 16) {
    return text.slice(11, 16)
  }
  return text.slice(0, 5) || '—'
}

export function todoStatusBadge(status: string, todayYmd: string, dueDate?: string | null): { label: string; tone: 'done' | 'warn' | 'muted' } {
  if (status === 'completed') {
    return { label: '완료', tone: 'done' }
  }
  if (dueDate && dueDate < todayYmd) {
    return { label: '지연됨', tone: 'warn' }
  }
  return { label: '미완료', tone: 'muted' }
}