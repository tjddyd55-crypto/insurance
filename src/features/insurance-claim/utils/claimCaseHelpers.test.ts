import { describe, expect, it } from 'vitest'
import type { ClaimDocumentFieldSpec } from '../api/claimRequestsApi'
import type { ClaimCaseCommonData } from '../api/claimCasesApi'
import {
  canSelectClaimCompany,
  caseStatusLabel,
  clearClaimCompanySelection,
  computeAgeFromSsn,
  estimateMaxCharsForTemplateField,
  faxStatusLabel,
  formatClaimCaseNumber,
  isMinorInsuredFromSsn,
  isTemplateFieldHiddenForClaimType,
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

const minimalCommon = (): ClaimCaseCommonData => ({
  insured: { name: '홍길동', ssn: '', phone: '' },
  contractorMode: 'same',
  contractor: { name: '', ssn: '', phone: '' },
  beneficiaryMode: 'insured',
  beneficiary: { name: '', ssn: '', phone: '' },
  claimData: {},
  paymentData: {},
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

  it('does not require accident date for disease', () => {
    expect(
      validateClaimInfoStepMinimal({
        ...minimalCommon(),
        claimData: { claimType: 'disease' },
      }),
    ).toBeNull()
  })

  it('requires accident or treatment date for injury', () => {
    expect(
      validateClaimInfoStepMinimal({
        ...minimalCommon(),
        claimData: { claimType: 'injury' },
      }),
    ).toMatch(/사고일자/)
  })
})

describe('caseStatusLabel', () => {
  it('maps request-level statuses in Korean', () => {
    expect(caseStatusLabel('downloaded')).toBe('다운로드됨')
    expect(caseStatusLabel('fax_ready')).toBe('팩스 준비')
    expect(caseStatusLabel('fax_sent')).toBe('팩스 발송')
    expect(caseStatusLabel('failed')).toBe('실패')
    expect(caseStatusLabel('cancelled')).toBe('취소')
  })
})

describe('formatClaimCaseNumber', () => {
  it('uses Asia/Seoul calendar date for UTC timestamps', () => {
    expect(formatClaimCaseNumber(42, '2026-12-07T16:30:00.000Z')).toBe('FC-20261208-42')
  })
})

describe('isTemplateFieldHiddenForClaimType', () => {
  it('hides accident datetime/place for disease only', () => {
    expect(isTemplateFieldHiddenForClaimType('claim_accident_datetime', 'disease')).toBe(true)
    expect(isTemplateFieldHiddenForClaimType('claim_accident_place', 'disease')).toBe(true)
    expect(isTemplateFieldHiddenForClaimType('claim_accident_datetime', 'injury')).toBe(false)
    expect(isTemplateFieldHiddenForClaimType('claim_accident_place', 'traffic')).toBe(false)
    expect(isTemplateFieldHiddenForClaimType('claim_type_disease', 'injury')).toBe(true)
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