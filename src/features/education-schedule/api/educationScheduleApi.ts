import { apiRequest, resolveApiErrorMessage, resolveApiUrl } from '../../../lib/apiClient'

const base = '/api/education-schedules'

export const EDUCATION_EMPHASIS_OPTIONS = [
  { value: 'normal', label: '일반 교육' },
  { value: 'highlight', label: '강조 (주요 교육)' },
  { value: 'important', label: '중요 (핵심 교육)' },
] as const
export type EducationEmphasis = (typeof EDUCATION_EMPHASIS_OPTIONS)[number]['value']
export type ScheduleInput = { date: string; title: string; instructor: string; emphasis?: EducationEmphasis }
export function educationEmphasisLabel(value?: EducationEmphasis) {
  return value === 'important' ? '중요 ★' : value === 'highlight' ? '강조' : ''
}
export type EducationSchedule = ScheduleInput & {
  id: string
  publicScope: 'GROUP_COMMON' | 'GA_COMMON' | 'BRANCH'
  scopeId: number
  canEdit: boolean
  canDelete: boolean
}
export type EducationScope = { key: string; type: EducationSchedule['publicScope']; id: number; label: string }
export type Holiday = { date: string; name: string }
export type EducationMonth = {
  month: string
  schedules: EducationSchedule[]
  holidays: Holiday[]
  canCreate: boolean
  canSelectScope: boolean
  readScopes: EducationScope[]
  writeScopes: EducationScope[]
  selectedScope: string | null
}
type Draft = {
  year: number | null
  month: number | null
  rows: { day: number | null; weekday: number | null; title: string; instructor: string; reviewReasons: string[] }[]
}
export type AnalyzedRow = ScheduleInput & {
  index: number
  day: number | null
  reviewReasons: string[]
  duplicate: boolean
}
export type AnalysisResult = {
  year: number | null
  month: number | null
  yearMonth: string | null
  needsYearMonthConfirm: boolean
  rows: AnalyzedRow[]
  excluded: { date: string; text: string; reason: 'holiday' }[]
  draft?: Draft
}
export type BulkResult = {
  created: number
  duplicate: number
  results: ({ status: 'created'; id: string } | { status: 'duplicate' })[]
}
export type ChatClarification = { kind: 'clarification'; message: string }
export type ChatPreview = AnalysisResult & { kind: 'preview' }
export type ChatParseResult = ChatClarification | ChatPreview

function scopedPath(path: string, scope: string, query: Record<string, string> = {}) {
  const params = new URLSearchParams(query)
  if (scope) params.set('scope', scope)
  return params.size ? `${path}?${params}` : path
}

export function loadEducationMonth(token: string, month: string, scope: string, signal: AbortSignal) {
  return apiRequest<EducationMonth>(scopedPath(base, scope, { month }), { token, signal })
}

export function saveEducationSchedule(token: string, scope: string, row: ScheduleInput, id?: string) {
  return apiRequest<{ schedule: EducationSchedule }>(id ? `${base}/${id}` : scopedPath(base, scope), {
    token,
    method: id ? 'PATCH' : 'POST',
    body: JSON.stringify(row),
  })
}

export function removeEducationSchedule(token: string, id: string) {
  return apiRequest<void>(`${base}/${id}`, { token, method: 'DELETE' })
}

export async function analyzeEducationImage(token: string, scope: string, file: File): Promise<AnalysisResult> {
  const body = new FormData()
  body.append('file', file)
  const response = await fetch(resolveApiUrl(scopedPath(`${base}/ai/analyze`, scope)), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(resolveApiErrorMessage(response.status, error))
  }
  return response.json()
}

export function confirmEducationImageMonth(token: string, scope: string, yearMonth: string, draft: Draft) {
  return apiRequest<AnalysisResult>(scopedPath(`${base}/ai/analyze`, scope, { yearMonth }), {
    token,
    method: 'POST',
    body: JSON.stringify({ draft }),
  })
}

export function bulkRegisterEducationSchedules(token: string, scope: string, rows: ScheduleInput[]) {
  return apiRequest<BulkResult>(scopedPath(`${base}/bulk`, scope), {
    token,
    method: 'POST',
    body: JSON.stringify({ rows }),
  })
}

export function parseEducationChat(token: string, scope: string, message: string, yearMonth: string) {
  return apiRequest<ChatParseResult>(scopedPath(`${base}/ai/parse-text`, scope), {
    token,
    method: 'POST',
    body: JSON.stringify({ message, yearMonth }),
  })
}
