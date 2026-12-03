import { educationEmphasisLabel, type EducationSchedule, type EducationScope } from '../api/educationScheduleApi'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

const SCOPE_FALLBACK: Record<EducationSchedule['publicScope'], string> = {
  GROUP_COMMON: '그룹 공통',
  GA_COMMON: 'GA 공통',
  BRANCH: '지점',
}

export type EducationDetailSource = EducationSchedule & {
  place?: string
  time?: string
  memo?: string
}

export type EducationDetailRow = { label: string; value: string }

export function formatEducationScheduleDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date
  const weekday = new Date(`${date}T00:00:00+09:00`).getDay()
  return `${date} (${WEEKDAYS[weekday]})`
}

export function educationScheduleScopeLabel(item: Pick<EducationSchedule, 'publicScope' | 'scopeId'>, scopes: EducationScope[] = []) {
  const matched = scopes.find((scope) => scope.type === item.publicScope && scope.id === item.scopeId)
  return matched?.label.trim() || SCOPE_FALLBACK[item.publicScope] || ''
}

function row(label: string, value: string | undefined): EducationDetailRow[] {
  const text = value?.replace(/\s+/gu, ' ').trim() ?? ''
  return text ? [{ label, value: text }] : []
}

export function educationScheduleDetailRows(item: EducationDetailSource, scopes: EducationScope[] = []): EducationDetailRow[] {
  return [
    ...row('교육기관/제목', item.title),
    ...row('강사/담당', item.instructor),
    ...row('교육일자', formatEducationScheduleDate(item.date)),
    ...row('교육일정 강조', educationEmphasisLabel(item.emphasis)),
    ...row('장소', item.place),
    ...row('시간', item.time),
    ...row('메모', item.memo),
    ...row('범위', educationScheduleScopeLabel(item, scopes)),
  ]
}
