/** server/sms/smsAiReferenceMaterialCategories.js 와 동일 code 집합 */
export const SMS_AI_REFERENCE_CATEGORY_CODES = [
  'new_product',
  'coverage_change',
  'premium_change',
  'eligibility_change',
  'sales_end',
  'health_info',
  'regulation_change',
  'other',
] as const

export type SmsAiReferenceCategoryCode = (typeof SMS_AI_REFERENCE_CATEGORY_CODES)[number]

const CATEGORY_LABELS: Record<SmsAiReferenceCategoryCode, string> = {
  new_product: '신규 보험상품',
  coverage_change: '보장 변경',
  premium_change: '보험료 변경',
  eligibility_change: '가입 조건 변경',
  sales_end: '판매 종료',
  health_info: '건강·의료 정보',
  regulation_change: '제도·규정 변경',
  other: '기타',
}

export function formatSmsAiReferenceCategoryLabel(code: string | null | undefined): string {
  const key = String(code ?? '').trim().toLowerCase()
  if (key in CATEGORY_LABELS) {
    return CATEGORY_LABELS[key as SmsAiReferenceCategoryCode]
  }
  return code ? String(code) : '—'
}

export function smsAiReferenceCategorySelectOptions(): { value: string; label: string }[] {
  return SMS_AI_REFERENCE_CATEGORY_CODES.map((value) => ({
    value,
    label: CATEGORY_LABELS[value],
  }))
}