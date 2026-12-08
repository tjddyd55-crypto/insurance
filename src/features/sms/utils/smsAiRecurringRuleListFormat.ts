/** AI 정기 규칙 목록 카드용 KST 일시 (YYYY-MM-DD HH:mm) */
export function formatAiRecurringScheduleKst(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) {
    return String(iso)
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(d)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`
}

/** KST 날짜만 (YYYY-MM-DD) — 참고자료 목록 등 */
export function formatAiRecurringDateKst(iso: string | null | undefined): string {
  const formatted = formatAiRecurringScheduleKst(iso)
  if (formatted === '—') return formatted
  const [datePart] = formatted.split(' ')
  return datePart ?? formatted
}

export function formatAiRecurringRuleLastRunStatusLabel(status: string | null | undefined): string {
  if (!status) return '실행 전'
  switch (status) {
    case 'COMPLETED':
      return '완료'
    case 'SKIPPED':
      return '건너뜀'
    case 'PENDING_APPROVAL':
      return '승인 대기'
    case 'FAILED':
      return '실패'
    case 'PARTIAL':
      return '일부 실패'
    case 'RUNNING':
      return '실행 중'
    default:
      return status
  }
}

export function summarizeAiRecurringKeywords(keywords: string[] | undefined, maxItems = 5): string {
  const list = (keywords ?? []).map((k) => k.trim()).filter(Boolean)
  if (list.length === 0) return '키워드 없음'
  const head = list.slice(0, maxItems).join(', ')
  if (list.length > maxItems) {
    return `${head} 외 ${list.length - maxItems}개`
  }
  return head
}