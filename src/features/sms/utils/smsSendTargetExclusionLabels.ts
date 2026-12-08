import { formatSmsAiGroupRestrictionBadge } from './smsAiGroupCustomerListPresentation'

const EXTRA_SKIP_LABELS: Record<string, string> = {
  duplicate_phone: '중복 번호',
  variable_missing: '변수 누락',
  customer_scope: '권한 없음',
}

/** 서버 skipReasonCounts / blockedReason 코드 → 확인 화면용 한글 라벨 */
export function formatSmsSendExclusionReasonCode(code: string | null | undefined): string {
  const normalized = String(code ?? '').trim()
  if (!normalized) {
    return ''
  }
  return (
    formatSmsAiGroupRestrictionBadge(normalized) ??
    EXTRA_SKIP_LABELS[normalized] ??
    normalized
  )
}

/** 제외 사유별 건수 요약 문자열 (예: "수신거부 2, 고객 수신거부 1") */
export function formatSmsSendExclusionReasonsSummary(
  counts: Record<string, number> | null | undefined,
): string | null {
  if (!counts) {
    return null
  }
  const parts = Object.entries(counts)
    .filter(([, count]) => Number(count) > 0)
    .map(([code, count]) => `${formatSmsSendExclusionReasonCode(code)} ${count}`)
  return parts.length ? parts.join(', ') : null
}