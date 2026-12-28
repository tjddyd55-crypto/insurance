import { apiRequest } from '../../../lib/apiClient'
import { useState, useEffect, useCallback } from 'react'
export type Job = {
  id: string
  company: string
  request_id: number
  status: string
  sent: number
  pages: number
  reason: string | null
  recipient: string
  revision: string
  created_at: string
  completed_at: string | null
  attempt?: string
  retry_of?: string | null
  auto_retry?: number
  next_retry_at?: string | null
  provider_status?: string | null
  actor?: string
  actor_name?: string | null
}
export type Doc = {
  company: string
  request: number
  pages: number
  revision: string
  recipient: string
  recipientSource?: 'request' | 'company' | 'none'
  fileName?: string
  last?: Job
}
type Data = {
  enabled: boolean
  docs?: Doc[]
  history?: Job[]
  mockMode?: boolean
  realSend?: boolean
  costConfirmed?: boolean
  unit?: number
  disclaimer?: string
}
export const labels: Record<string, string> = {
  QUEUED: '접수',
  SUBMITTING: '접수',
  ACCEPTED: '접수',
  PROCESSING: '접수',
  SENDING: '전송중',
  SUCCESS: '성공',
  FAILED: '실패',
  PARTIAL_SUCCESS: '일부 성공',
  UNKNOWN: '확인 필요',
  CANCELED: '실패',
}
const inFlight = new Set([
  'QUEUED',
  'SUBMITTING',
  'ACCEPTED',
  'PROCESSING',
  'SENDING',
])
const terminal = new Set([
  'SUCCESS',
  'FAILED',
  'PARTIAL_SUCCESS',
  'CANCELED',
])
export const locked = (d: Doc) =>
  !!d.last &&
  !d.last.completed_at &&
  inFlight.has(d.last.status) &&
  !hasScheduledAutoRetry(d.last)
export const unknownResendWarning =
  '이전 발송 결과를 확인하지 못했습니다. 중복 발송될 수 있으니 보험사 접수 여부를 확인한 뒤 재발송해 주세요.'
export const duplicateSuccessConfirm =
  '이미 발송 완료된 건입니다. 다시 보내시겠습니까?'
export const riskyDuplicateConfirm =
  '이미 발송되었을 수 있는 건입니다. 보험사 수신 여부를 확인했나요? 다시 보내시겠습니까?'

export function needsConfirmDuplicateForLast(last: Job | undefined): boolean {
  if (!last) return false
  if (last.status === 'SUCCESS') return true
  if (last.status === 'PARTIAL_SUCCESS') return true
  if (last.status === 'UNKNOWN') return true
  if (last.status === 'FAILED' && last.provider_status === 'RESULT_UNKNOWN') {
    return true
  }
  return false
}

export function duplicateConfirmMessageForLast(last: Job | undefined): string {
  if (last?.status === 'SUCCESS') return duplicateSuccessConfirm
  return riskyDuplicateConfirm
}

export function hasScheduledAutoRetry(job: Job | undefined): boolean {
  if (!job?.next_retry_at || job.completed_at) return false
  if (job.status !== 'QUEUED') return false
  return new Date(job.next_retry_at).getTime() > Date.now()
}

export const status = (d: Doc) => (d.last ? labels[d.last.status] ?? d.last.status : '미발송')

function formatRetryAt(iso: string | null | undefined): string {
  if (!iso) return ''
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  return new Intl.DateTimeFormat('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Seoul',
  }).format(dt)
}

export function scheduledRetryLabel(job: Job | undefined): string {
  if (!job?.next_retry_at) return ''
  if (job.completed_at) return ''
  if (terminal.has(job.status) && job.status !== 'FAILED') return ''
  const scheduled = new Date(job.next_retry_at).getTime() > Date.now()
  if (!scheduled && job.status !== 'QUEUED') return ''
  const at = formatRetryAt(job.next_retry_at)
  return at ? `자동 재시도 예정 (${at})` : ''
}

export function attemptBadge(job: Job): string | null {
  if (job.retry_of) return '자동 재시도'
  if (job.attempt && job.attempt !== 'first') return '재전송'
  return null
}

function needsPolling(history: Job[] | undefined) {
  return !!history?.some((j) => {
    if (!j.completed_at) return true
    if (j.next_retry_at && new Date(j.next_retry_at).getTime() > Date.now()) {
      return true
    }
    return false
  })
}

export function formatRecipient(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.startsWith('02') && digits.length >= 9) {
    return digits.length === 9
      ? `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`
      : `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`
  }
  if (digits.startsWith('050') && digits.length === 11) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`
  }
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
  }
  return raw
}

export function estimateCostLabel(
  pages: number,
  unit: number | undefined,
  costConfirmed: boolean | undefined,
): string {
  if (costConfirmed && unit != null && unit > 0) {
    return `예상 ${BigInt(pages) * BigInt(unit)}원`
  }
  return '요금 확인 필요'
}

export function useFax(token: string, id: number, version: string) {
  const path = '/api/insurance-claim/cases/' + id + '/faxes'
  const [data, setData] = useState<Data>()
  const [selected, set] = useState<Doc[]>([])
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [refresh, reload] = useState(0)
  useEffect(() => {
    let ignore = false
    let timer: ReturnType<typeof setTimeout>
    const read = async () => {
      try {
        const result = await apiRequest<Data>(path, { token })
        if (ignore) return
        setData(result)
        if (needsPolling(result.history)) timer = setTimeout(read, 4000)
      } catch {
        if (!ignore) fail('팩스 상태를 조회하지 못했습니다.')
      }
    }
    void read()
    return () => {
      ignore = true
      clearTimeout(timer)
    }
  }, [token, path, version, refresh])
  const docs = data?.docs ?? []
  const ready = selected.filter((d) => d.recipient.trim())
  const excluded = selected.filter((d) => !d.recipient.trim())
  const invalid = ready.some(
    (d) =>
      !/^0(?:2\d{7,8}|(?:3[1-3]|4[1-4]|5[1-5]|6[1-4]|70)\d{7,8}|50\d{8,9})$/.test(
        d.recipient
          .replace(/[\s-]/g, '')
          .replace(/^\+82\(0\)/, '0')
          .replace(/^\+82/, '0'),
      ),
  )
  const needsDuplicateConfirm = ready.some((d) =>
    needsConfirmDuplicateForLast(d.last),
  )
  const send = async (
    confirmDuplicate = false,
    cancelScheduledRetry = false,
  ) => {
    if (!ready.length || invalid || busy) return
    if (needsDuplicateConfirm && !confirmDuplicate) return false
    wait(true)
    fail('')
    try {
      await apiRequest(path, {
        token,
        method: 'POST',
        body: JSON.stringify({
          confirmed: true,
          items: ready.map((d) => ({
            request: d.request,
            revision: d.revision,
            recipient: d.recipient,
            previous: d.last?.id,
            resend: !!d.last,
            confirmDuplicate: needsConfirmDuplicateForLast(d.last)
              ? confirmDuplicate
              : undefined,
            cancelScheduledRetry: hasScheduledAutoRetry(d.last)
              ? cancelScheduledRetry
              : undefined,
          })),
        }),
      })
      reload((n) => n + 1)
      return true
    } catch (e) {
      fail(e instanceof Error ? e.message : '요청 실패')
      reload((n) => n + 1)
    } finally {
      wait(false)
    }
  }
  const begin = useCallback((items: Doc[]) => {
    fail('')
    set(items.filter((d) => !locked(d)))
  }, [])
  return {
    docs,
    history: data?.history ?? [],
    enabled: data?.enabled,
    selected,
    set,
    ready,
    invalid,
    busy,
    error,
    send,
    begin,
    excluded,
    needsDuplicateConfirm,
    mockMode: data?.mockMode !== false && !data?.realSend,
    costConfirmed: data?.costConfirmed,
    unit: data?.unit,
    disclaimer: data?.disclaimer,
    unknownResendWarning,
    duplicateSuccessConfirm,
    riskyDuplicateConfirm,
    duplicateConfirmMessageForLast,
    hasScheduledAutoRetry,
    message:
      ready.length +
      '개 보험회사 발송 · 번호 미입력(팩스번호 입력 필요) ' +
      excluded.length +
      '곳 제외' +
      (ready.some((d) => d.last) ? ' · 재발송 포함' : '') +
      (ready.some((d) => d.last?.status === 'UNKNOWN')
        ? ' · ' + unknownResendWarning
        : ''),
  }
}