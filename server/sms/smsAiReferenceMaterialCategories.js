/** 참고자료 AI 분류 category SSOT */
export const SMS_AI_REFERENCE_CATEGORIES = Object.freeze([
  'new_product',
  'coverage_change',
  'premium_change',
  'eligibility_change',
  'sales_end',
  'health_info',
  'regulation_change',
  'other',
])

/**
 * @param {unknown} value
 */
export function normalizeReferenceCategory(value) {
  const v = String(value ?? '').trim().toLowerCase()
  if (SMS_AI_REFERENCE_CATEGORIES.includes(v)) {
    return v
  }
  return 'other'
}