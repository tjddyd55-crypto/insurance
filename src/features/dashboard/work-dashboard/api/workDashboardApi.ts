import { apiRequest } from '../../../../lib/apiClient'

export type WorkDashboardSectionEnvelope<T> = {
  status: 'ok' | 'error'
  data?: T
  message?: string
}

export type WorkDashboardSummary = {
  generatedAt: string
  todayYmd: string
  greetingDateLabel: string
  userDisplayName: string
  role: string
  sectionFlags: Record<string, boolean>
  sections: Record<string, WorkDashboardSectionEnvelope<unknown>>
}

function readSummaryPayload(raw: unknown): WorkDashboardSummary {
  if (!raw || typeof raw !== 'object') {
    throw new Error('업무 대시보드 데이터 형식이 올바르지 않습니다.')
  }
  const body = raw as { data?: unknown } & Partial<WorkDashboardSummary>
  if (body.sections && body.todayYmd) {
    return body as WorkDashboardSummary
  }
  if (body.data && typeof body.data === 'object') {
    return readSummaryPayload(body.data)
  }
  throw new Error('업무 대시보드 데이터를 읽지 못했습니다.')
}

export async function fetchWorkDashboardSummary(token: string): Promise<WorkDashboardSummary> {
  const raw = await apiRequest<unknown>('/api/work-dashboard/summary', { token })
  return readSummaryPayload(raw)
}