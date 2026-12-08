import type { AiRecurringOccurrenceHistory } from '../types/smsAiRecurringTypes'

export function formatAiRecurringTargetTypeLabel(type: string | null | undefined): string {
  switch (String(type ?? '').toLowerCase()) {
    case 'manual_group':
      return '수동 그룹'
    case 'ai_group':
      return 'AI 그룹'
    case 'all_sendable':
      return '전체 발송 가능 고객'
    default:
      return type ? String(type) : '—'
  }
}

export function formatAiRecurringSendStatusLabel(occ: AiRecurringOccurrenceHistory): string {
  if (occ.runMode === 'SIMULATED_SEND' || (occ.runCounts?.simulated ?? 0) > 0) {
    return '모의 발송(실제 미발송)'
  }
  if (occ.runStatus === 'COMPLETED' && occ.runMode === 'REAL_SEND') {
    return '실제 발송 완료'
  }
  if (occ.runStatus === 'FAILED') {
    return '발송 실패'
  }
  if (!occ.runId) {
    return '미발송'
  }
  if (occ.runOutcomeLabel === '시뮬레이션') {
    return '모의 발송(실제 미발송)'
  }
  return occ.runOutcomeLabel ?? occ.runStatus ?? '—'
}

export function formatAiRecurringAiStatusLabel(status: string): string {
  switch (status) {
    case 'GENERATED':
      return 'AI 작성 완료'
    case 'FAILED':
      return 'AI 작성 실패'
    case 'SKIPPED':
      return 'AI 생략'
    case 'PENDING':
      return 'AI 대기'
    default:
      return status
  }
}

export function formatAiRecurringApprovalLabel(status: string): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      return '승인 대기'
    case 'APPROVED':
      return '승인됨'
    case 'REJECTED':
      return '반려'
    case 'SENDING':
      return '발송 중'
    case 'NONE':
      return '해당 없음'
    default:
      return status
  }
}