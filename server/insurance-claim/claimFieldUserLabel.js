const HANGUL_RE = /[\u3131-\u318E\uAC00-\uD7A3]/

/**
 * consent_p2_claim_accident_place → claim_accident_place
 * @param {string} fieldKey
 */
export function normalizeClaimFieldKeyForLabel(fieldKey) {
  let key = String(fieldKey ?? '').trim()
  key = key.replace(/^consent_p\d+_/i, '')
  key = key.replace(/_\d+$/, '')
  return key
}

/**
 * @param {string} fieldKey
 * @param {string | null | undefined} label
 * @returns {string}
 */
export function resolveClaimFieldUserLabel(fieldKey, label) {
  const rawLabel = String(label ?? '').trim()
  if (rawLabel && HANGUL_RE.test(rawLabel)) {
    return rawLabel
  }

  const key = normalizeClaimFieldKeyForLabel(fieldKey)
  const lower = key.toLowerCase()

  const exact = {
    insured_name: '피보험자 이름',
    claim_applicant_name: '청구인 이름',
    claim_beneficiary_name: '수익자 이름',
    beneficiary_name: '수익자 이름',
    contractor_name: '계약자 이름',
    signatory_name: '서명자 이름',
    guardian_name: '법정대리인 이름',
    guardian_1_name: '법정대리인(1) 이름',
    guardian_2_name: '법정대리인(2) 이름',
    guardian_ssn: '법정대리인 주민등록번호',
    guardian_phone: '법정대리인 연락처',
    guardian_relation: '피보험자와의 관계',
    signature_guardian: '법정대리인 서명',
    signature_guardian_2: '법정대리인(2) 서명',
    signature_joint_custody: '공동친권자 서명',
    insured_address: '피보험자 주소',
    claim_notify_mail_address: '우편 수령 주소',
    claim_accident_place: '사고장소',
    claim_description: '사고경위',
    claim_diagnosis: '진단명',
    claim_diagnosis_code: '질병코드',
    payment_account_holder: '예금주',
    payment_account_number: '계좌번호',
    payment_bank_name: '은행명',
    insured_phone: '피보험자 연락처',
    claim_notify_phone: '알림 받을 연락처',
    claim_auto_phone: '자동차보험 담당자 연락처',
    claim_notify_fax: '팩스번호',
    claim_notify_email: '이메일',
    claim_hospital_name: '병원명',
    insured_job: '직업',
    claim_accident_datetime: '사고일시',
  }
  if (exact[key] || exact[lower]) {
    return exact[key] ?? exact[lower]
  }

  if (lower.endsWith('_address') || lower.includes('_address_')) {
    if (lower.startsWith('insured_')) return '피보험자 주소'
    if (lower.startsWith('contractor_')) return '계약자 주소'
    if (lower.startsWith('claim_notify_')) return '우편 수령 주소'
    return '주소'
  }
  if (lower.endsWith('_phone') || lower.includes('_phone_')) {
    if (lower.startsWith('insured_')) return '피보험자 연락처'
    if (lower.startsWith('guardian')) return '법정대리인 연락처'
    if (lower.startsWith('contractor_')) return '계약자 연락처'
    if (lower.startsWith('claim_notify_')) return '알림 받을 연락처'
    if (lower.startsWith('claim_auto_')) return '자동차보험 담당자 연락처'
    return '연락처'
  }
  if (lower.includes('beneficiary') && lower.includes('name')) return '수익자 이름'
  if (lower.includes('insured') && lower.includes('name')) return '피보험자 이름'
  if (lower.includes('contractor') && lower.includes('name')) return '계약자 이름'
  if (lower.includes('applicant') && lower.includes('name')) return '청구인 이름'
  if (lower.includes('guardian') && lower.includes('name')) return '법정대리인 이름'
  if (lower.includes('account_holder') || lower.includes('payment_account_holder')) return '예금주'
  if (lower.includes('account_number') || lower.includes('payment_account_number')) return '계좌번호'
  if (lower.includes('accident_place')) return '사고장소'
  if (lower.includes('claim_description') || lower.endsWith('_description')) return '사고경위'
  if (lower.includes('diagnosis_code')) return '질병코드'
  if (lower.includes('diagnosis')) return '진단명'

  return '입력 항목'
}