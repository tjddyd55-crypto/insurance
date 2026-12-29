import type { FaxAdminRow } from './faxAdmin.types'
import { labels } from '../../../insurance-claim/components/useFax'

export function filterFaxAdminRows(rows: FaxAdminRow[], term: string) {
  return rows.filter((r) =>
    [r.actor, r.company, r.case_id, r.ga_id, labels[r.status]]
      .join(' ')
      .includes(term),
  )
}

export function faxAdminDay(date: Date) {
  return new Date(date.getTime() + 32400000).toISOString().slice(0, 10)
}

export function computeTotalsParts(rows: FaxAdminRow[]): string[] {
  const count = (s: string) => rows.filter((r) => r.status === s).length
  return [
    rows.length + '건',
    rows.reduce((a, r) => a + r.pages, 0) + '쪽 요청',
    rows.reduce((a, r) => a + r.sent, 0) + '쪽 전송',
    ...Object.entries(labels)
      .filter(([s]) => count(s))
      .map(([s, label]) => label + ' ' + count(s)),
    '성공률 ' + Math.round((count('SUCCESS') * 100) / (rows.length || 1)) + '%',
    '예상 변동원가 ' +
      rows.reduce((a, r) => a + BigInt(r.estimated ?? 0), 0n) +
      '원',
    rows.some((r) => r.confirmed === null)
      ? '확정 원가 미정'
      : '확정 ' +
        rows.reduce((a, r) => a + BigInt(r.confirmed ?? 0), 0n) +
        '원',
  ]
}

export function formatFaxRowDateTime(iso: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

const IN_FLIGHT = new Set([
  'QUEUED',
  'SUBMITTING',
  'ACCEPTED',
  'PROCESSING',
  'SENDING',
])

export function faxStatusBadgeModifier(status: string): 'success' | 'danger' | 'progress' | 'neutral' {
  if (status === 'SUCCESS') return 'success'
  if (status === 'FAILED' || status === 'CANCELED') return 'danger'
  if (IN_FLIGHT.has(status) || status === 'UNKNOWN') return 'progress'
  if (status === 'PARTIAL_SUCCESS') return 'neutral'
  return 'neutral'
}