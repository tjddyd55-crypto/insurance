import { apiRequest } from '../../../lib/apiClient'
import { useState, useEffect, useCallback } from 'react'
type Job = {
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
}
type Doc = {
  company: string
  request: number
  pages: number
  revision: string
  recipient: string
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
  QUEUED: '발송 대기',
  SUBMITTING: '발송 대기',
  ACCEPTED: '발송 대기',
  PROCESSING: '발송 대기',
  SENDING: '발송 중',
  SUCCESS: '발송 완료',
  FAILED: '발송 실패',
  PARTIAL_SUCCESS: '일부 페이지 발송·확인 필요',
  UNKNOWN: '확인 필요',
  CANCELED: '발송 취소',
}
const inFlight = new Set([
  'QUEUED',
  'SUBMITTING',
  'ACCEPTED',
  'PROCESSING',
  'SENDING',
])
export const locked = (d: Doc) =>
  !!d.last && !d.last.completed_at && inFlight.has(d.last.status)
export const unknownResendWarning =
  '이전 발송 결과를 확인하지 못했습니다. 중복 발송될 수 있으니 보험사 접수 여부를 확인한 뒤 재발송해 주세요.'
export const status = (d: Doc) => (d.last ? labels[d.last.status] : '미발송')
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
        if (result.history?.some((j) => !j.completed_at))
          timer = setTimeout(read, 4000)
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
  const send = async () => {
    if (!ready.length || invalid || busy) return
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
    mockMode: data?.mockMode !== false && !data?.realSend,
    costConfirmed: data?.costConfirmed,
    unit: data?.unit,
    disclaimer: data?.disclaimer,
    unknownResendWarning,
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
