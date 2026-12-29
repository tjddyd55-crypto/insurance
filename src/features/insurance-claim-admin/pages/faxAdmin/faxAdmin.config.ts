export const FAX_ADMIN_NUMERIC_FIELDS = {
  price: '모의 장당 이용료(원)',
  freePages: '월 무료 제공(쪽)',
  unit: '장당 원가(원)',
  monthly: '월 기본료(원)',
  limit: '월 한도(쪽, 0 무제한)',
  userLimit: '개인 월 한도(쪽, 0 무제한)',
  rate: '분당 요청 수',
} as const

export type FaxAdminNumericFieldKey = keyof typeof FAX_ADMIN_NUMERIC_FIELDS