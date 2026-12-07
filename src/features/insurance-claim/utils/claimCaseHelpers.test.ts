import { describe, expect, it } from 'vitest'
import type { ClaimDocumentFieldSpec } from '../api/claimRequestsApi'
import type { ClaimCaseCommonData } from '../api/claimCasesApi'
import {
  canSelectClaimCompany,
  clearClaimCompanySelection,
  computeAgeFromSsn,
  estimateMaxCharsForTemplateField,
  faxStatusLabel,
  isMinorInsuredFromSsn,
  longTextOverflowWarning,
  maskResidentNumber,
  resolvePaymentHolderFromCommonData,
  toggleClaimCompanySelection,
  unionTemplateFieldsAcrossCompanies,
  validateClaimInfoStepMinimal,
} from './claimCaseHelpers'

describe('maskResidentNumber', () => {
  it('masks tail digits', () => {
    expect(maskResidentNumber('840215-1234567')).toBe('840215-*******')
  })
})

describe('minor age', () => {
  it('detects minor from ssn', () => {
    const ref = new Date('2026-06-01')
    expect(isMinorInsuredFromSsn('101231-4123456', ref)).toBe(true)
    expect(computeAgeFromSsn('840215-1234567', ref)).toBeGreaterThanOrEqual(19)
  })
})

describe('unionTemplateFieldsAcrossCompanies', () => {
  it('deduplicates by mapping key', () => {
    const a: ClaimDocumentFieldSpec[] = [
      { fieldKey: 'claim_accident_date', label: '사고일', fieldType: 'date' },
    ]
    const b: ClaimDocumentFieldSpec[] = [
      { fieldKey: 'claim_accident_date', label: '사고일', fieldType: 'date', required: true },
    ]
    const merged = unionTemplateFieldsAcrossCompanies([a, b])
    expect(merged.length).toBe(1)
    expect(merged[0]?.required).toBe(true)
  })
})

describe('estimateMaxCharsForTemplateField', () => {
  it('approximates from placement width', () => {
    const n = estimateMaxCharsForTemplateField({
      fieldKey: 'claim_accident_content',
      label: '사고경위',
      placements: [{ width: 190, height: 40 }],
    })
    expect(n).toBeGreaterThan(10)
    expect(longTextOverflowWarning('x'.repeat((n ?? 0) + 5), n)).toMatch(/최대 약/)
  })
})

describe('resolvePaymentHolderFromCommonData', () => {
  it('uses contractor when holder mode is contractor', () => {
    const common: ClaimCaseCommonData = {
      insured: { name: '피보', ssn: '', phone: '' },
      contractorMode: 'different',
      contractor: { name: '계약', ssn: '111111-1', phone: '' },
      beneficiaryMode: 'insured',
      beneficiary: { name: '', ssn: '', phone: '' },
      claimData: {},
      paymentData: { holderMode: 'contractor', accountType: 'manual' },
    }
    expect(resolvePaymentHolderFromCommonData(common).name).toBe('계약')
  })
})

describe('validateClaimInfoStepMinimal', () => {
  it('requires insured name and claim type', () => {
    expect(
      validateClaimInfoStepMinimal({
        insured: { name: '', ssn: '', phone: '' },
        contractorMode: 'same',
        contractor: { name: '', ssn: '', phone: '' },
        beneficiaryMode: 'insured',
        beneficiary: { name: '', ssn: '', phone: '' },
        claimData: {},
        paymentData: {},
      }),
    ).toMatch(/피보험자/)
  })
})

describe('company multi-select', () => {
  it('toggle and clear respect locks', () => {
    expect(toggleClaimCompanySelection([1], 2, new Set())).toEqual([1, 2])
    expect(clearClaimCompanySelection(new Set([3]))).toEqual([3])
    expect(canSelectClaimCompany(false, false)).toBe(false)
  })
})

describe('faxStatusLabel', () => {
  it('never shows sent for not_ready', () => {
    expect(faxStatusLabel('not_ready')).toBe('팩스 미연동')
    expect(faxStatusLabel('pending')).toBe('발송 대기 준비')
    expect(faxStatusLabel('sent')).toBe('발송 완료')
  })
})