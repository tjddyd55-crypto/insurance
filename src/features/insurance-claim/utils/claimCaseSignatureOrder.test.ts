import { describe, expect, it } from 'vitest'
import type { ClaimCaseRecord, ClaimSignatureStatusItem } from '../api/claimCasesApi'
import { claimSignerPadKey } from './claimSignaturePadKey'
import { buildClaimCaseSignatureOrderedPersons } from './claimCaseSignatureOrder'

function minimalCase(overrides?: Partial<ClaimCaseRecord['commonData']>): ClaimCaseRecord {
  return {
    id: 1,
    gaId: 1,
    customerId: 10,
    createdBy: 'u',
    entryType: 'new',
    sourceCaseId: null,
    sourceRequestId: null,
    customerClaimRequestId: null,
    status: 'draft',
    commonData: {
      insured: { name: '아이', ssn: '150101-3234567', phone: '', address: '', job: '' },
      contractorMode: 'different',
      contractor: { name: '계약자', ssn: '800101-1234567', phone: '010', address: '', job: '' },
      beneficiaryMode: 'insured',
      beneficiary: { name: '', ssn: '', phone: '' },
      claimData: {},
      paymentData: { accountType: 'auto_debit' },
      ...overrides,
    },
    attachments: [],
    createdAt: '',
    updatedAt: '',
    appSubmittedAt: null,
    requests: [
      {
        id: 100,
        insuranceCompanyId: 5,
        companyName: '테스트손해',
        companyType: 'non_life',
        status: 'draft',
        faxStatus: 'none',
        downloadCount: 0,
        generated: false,
        companyOverrides: {},
      },
    ],
  }
}

function statusRow(requiredSigners: ClaimSignatureStatusItem['requiredSigners']): ClaimSignatureStatusItem[] {
  return [
    {
      requestId: 100,
      documentRevision: 'v1',
      documentsReady: true,
      locked: false,
      requiredSigners,
    },
  ]
}

describe('buildClaimCaseSignatureOrderedPersons', () => {
  it('does not crash when saved guardian is null before autosave', () => {
    const caseRecord = minimalCase({
      guardian: null,
    })
    const commonData = {
      ...caseRecord.commonData,
      guardianMode: 'custom' as const,
      guardian: { name: '삼촌', ssn: '790101-1234567', phone: '010', relationToInsured: '삼촌' },
    }
    const ordered = buildClaimCaseSignatureOrderedPersons(
      commonData,
      caseRecord,
      statusRow([
        {
          role: 'guardian',
          label: '법정대리인',
          personName: '삼촌',
          personKey: 'guardian-key',
          state: 'missing',
          method: null,
        },
      ]),
    )
    const guardian = ordered.find((row) => row.role === 'guardian')
    expect(guardian?.name).toBe('삼촌')
  })

  it('does not duplicate custom guardian pads', () => {
    const guardian = { name: '삼촌', ssn: '790101-1234567', phone: '010', relationToInsured: '삼촌' }
    const caseRecord = minimalCase({ guardianMode: 'custom', guardian })
    const commonData = { ...caseRecord.commonData, guardianMode: 'custom' as const, guardian }
    const ordered = buildClaimCaseSignatureOrderedPersons(
      commonData,
      caseRecord,
      statusRow([
        {
          role: 'guardian',
          label: '법정대리인',
          personName: '삼촌',
          personKey: 'guardian-key',
          state: 'missing',
          method: null,
        },
      ]),
    )
    const pads = ordered.filter((row) => row.role === 'guardian')
    const keys = pads.map((row) => claimSignerPadKey(row.role, row.name))
    expect(pads).toHaveLength(1)
    expect(new Set(keys).size).toBe(1)
  })

  it('merges insured unifiedWithRole contractor into contractor pad only', () => {
    const caseRecord = minimalCase({
      guardianMode: 'contractor',
      guardianConfirmedAsContractor: true,
    })
    const commonData = { ...caseRecord.commonData }
    const ordered = buildClaimCaseSignatureOrderedPersons(
      commonData,
      caseRecord,
      statusRow([
        {
          role: 'insured',
          label: '피보험자(법정대리인 서명)',
          personName: '어머니',
          personKey: 'insured-proxy',
          state: 'missing',
          method: null,
          unifiedWithRole: 'contractor',
          signedBy: 'guardian',
        },
        {
          role: 'contractor',
          label: '계약자',
          personName: '어머니',
          personKey: 'contractor-key',
          state: 'missing',
          method: null,
        },
      ]),
    )
    expect(ordered.some((row) => row.role === 'insured')).toBe(false)
    const contractor = ordered.find((row) => row.role === 'contractor')
    expect(contractor?.targets).toHaveLength(1)
    expect(ordered.filter((row) => row.role === 'contractor')).toHaveLength(1)
  })
})