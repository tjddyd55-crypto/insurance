/** GA 담당자 계정 UI — 서버 delegatePasswordRule.js 와 동일 메시지 */

export const DELEGATE_PASSWORD_MIN = 6
export const DELEGATE_PASSWORD_MAX = 100
export const DELEGATE_PASSWORD_HINT = '6자 이상'
export const DELEGATE_PASSWORD_TOO_SHORT_MSG = '비밀번호는 6자 이상이어야 합니다.'
export const DELEGATE_PASSWORD_TOO_LONG_MSG = '비밀번호는 100자 이하여야 합니다.'

export function getDelegatePasswordValidationError(password: string): string | null {
  if (password.length < DELEGATE_PASSWORD_MIN) {
    return DELEGATE_PASSWORD_TOO_SHORT_MSG
  }
  if (password.length > DELEGATE_PASSWORD_MAX) {
    return DELEGATE_PASSWORD_TOO_LONG_MSG
  }
  return null
}

/** 비밀번호 재설정: 빈 값은 기존 유지, 입력 시 길이만 검증 */
export function getDelegatePasswordResetValidationError(password: string): string | null {
  if (password.trim() === '') {
    return null
  }
  return getDelegatePasswordValidationError(password)
}