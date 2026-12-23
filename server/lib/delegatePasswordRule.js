/** GA 담당자(GA_ADMIN/GA_STAFF) 계정 생성·재설정용 비밀번호 길이 규칙 (복잡도 없음) */

export const DELEGATE_PASSWORD_MIN_LENGTH = 6
export const DELEGATE_PASSWORD_MAX_LENGTH = 100

/**
 * @param {unknown} password
 * @returns {string | null} 오류 메시지 또는 null(통과)
 */
export function validateDelegatePassword(password) {
  if (typeof password !== 'string') {
    return '비밀번호를 입력해 주세요.'
  }
  if (password.length < DELEGATE_PASSWORD_MIN_LENGTH) {
    return '비밀번호는 6자 이상이어야 합니다.'
  }
  if (password.length > DELEGATE_PASSWORD_MAX_LENGTH) {
    return '비밀번호는 100자 이하여야 합니다.'
  }
  return null
}