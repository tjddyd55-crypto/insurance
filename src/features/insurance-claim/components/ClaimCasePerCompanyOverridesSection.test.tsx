import { describe, expect, it } from 'vitest'
import {
  buildClearRequestOverridesPatch,
  buildRequestOverridesPatch,
} from './ClaimCasePerCompanyOverridesSection'

describe('ClaimCasePerCompanyOverridesSection helpers', () => {
  it('buildRequestOverridesPatch maps payment and beneficiary', () => {
    const patch = buildRequestOverridesPatch({
      enabled: true,
      accountType: 'normal',
      bankName: '국민',
      accountNumber: '123',
      holderMode: 'custom',
      accountHolder: '홍길동',
      beneficiaryMode: 'custom',
      beneficiaryName: '수익자',
    })
    expect(patch.beneficiary).toEqual({ mode: 'custom', name: '수익자' })
    expect(patch.paymentData?.accountType).toBe('normal')
    expect(patch.paymentData?.bankName).toBe('국민')
  })

  it('buildClearRequestOverridesPatch nulls override keys', () => {
    const patch = buildClearRequestOverridesPatch()
    expect(patch.beneficiary).toBeNull()
    expect(patch.paymentData).toBeNull()
    expect(patch.companySpecificFields).toBeNull()
  })
})