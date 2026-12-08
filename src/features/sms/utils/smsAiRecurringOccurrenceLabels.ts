import type { AiRecurringOccurrenceHistory } from '../types/smsAiRecurringTypes'
import { formatSmsAiGroupRestrictionBadge } from './smsAiGroupCustomerListPresentation'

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

/** 이력 한 줄용 — 접두어 「AI 생성:」 과 조합 */
export function formatAiRecurringAiStatusLabel(status: string): string {
  switch (status) {
    case 'GENERATED':
      return '완료'
    case 'FAILED':
      return '실패'
    case 'SKIPPED':
      return '생략'
    case 'PENDING':
      return '대기'
    default:
      return status
  }
}

/** 이력 한 줄용 — 접두어 「승인:」 과 조합 */
export function formatAiRecurringApprovalLabel(status: string): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      return '대기'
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

export function formatAiRecurringFailureReason(code: string | null | undefined): string {
  if (!code) return ''
  switch (code) {
    case 'no_sendable_targets':
      return '발송 가능 대상 없음'
    case 'no_reference_material':
      return '참고자료 없음'
    case 'inactive':
      return '비활성 규칙'
    default:
      return code
  }
}

export function formatAiRecurringReviewReason(code: string | null | undefined): string {
  if (!code) return ''
  switch (code) {
    case 'specific_insurer_product':
      return '특정 보험사·상품 언급(확인 필요)'
    case 'promotional_language':
      return '광고성 문구(확인 필요)'
    case 'premium_or_coverage_amount':
    case 'specific_premium_or_amount':
      return '보험료·보장금액(확인 필요)'
    case 'eligibility_condition':
      return '가입 조건·나이(확인 필요)'
    case 'claim_payment_likelihood':
      return '보험금 지급 가능성(확인 필요)'
    case 'promotional':
      return '광고성 문구(확인 필요)'
    default:
      if (code.includes(',')) {
        return code
          .split(',')
          .map((part) => formatAiRecurringReviewReason(part.trim()))
          .join(', ')
      }
      return code
  }
}

export function formatAiRecurringExcludedReasonCode(code: string): string {
  const normalized = code.trim()
  if (!normalized) return code

  if (normalized === 'opt_out' || normalized === 'customer_sms_opt_out') {
    return formatSmsAiGroupRestrictionBadge(normalized) ?? normalized
  }

  switch (normalized) {
    case 'no_phone':
    case 'missing_phone':
      return '휴대폰 번호 없음'
    case 'invalid_phone':
      return '휴대폰 번호 오류'
    case 'deleted':
      return '삭제된 고객'
    case 'opt_out_or_blocked':
    case 'restricted':
      return '발송 제한'
    case 'duplicate':
      return '중복'
    default:
      if (normalized.toLowerCase().includes('medical')) {
        return '의료정보 필터'
      }
      return normalized
  }
}

export function formatAiRecurringExcludedReasonsSummary(
  reasons: Record<string, number> | null | undefined,
): string | null {
  if (!reasons || Object.keys(reasons).length === 0) {
    return null
  }
  return Object.entries(reasons)
    .map(([k, v]) => `${formatAiRecurringExcludedReasonCode(k)} ${v}`)
    .join(', ')
}