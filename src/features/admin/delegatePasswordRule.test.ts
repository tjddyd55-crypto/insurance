import { describe, expect, it } from 'vitest'

import {
  DELEGATE_PASSWORD_TOO_LONG_MSG,
  DELEGATE_PASSWORD_TOO_SHORT_MSG,
  getDelegatePasswordResetValidationError,
  getDelegatePasswordValidationError,
} from './delegatePasswordRule'

describe('delegatePasswordRule (t1019)', () => {
  it('rejects short passwords on create', () => {
    expect(getDelegatePasswordValidationError('12345')).toBe(DELEGATE_PASSWORD_TOO_SHORT_MSG)
    expect(getDelegatePasswordValidationError('abcdef')).toBeNull()
  })

  it('rejects overly long passwords', () => {
    expect(getDelegatePasswordValidationError('a'.repeat(101))).toBe(DELEGATE_PASSWORD_TOO_LONG_MSG)
  })

  it('reset allows empty password', () => {
    expect(getDelegatePasswordResetValidationError('')).toBeNull()
    expect(getDelegatePasswordResetValidationError('   ')).toBeNull()
    expect(getDelegatePasswordResetValidationError('12')).toBe(DELEGATE_PASSWORD_TOO_SHORT_MSG)
  })
})