import { describe, expect, it } from 'vitest'
import type { ClaimCaseRecord } from '../api/claimCasesApi'

function companyList(row: ClaimCaseRecord | null): string {
  const reqs = row?.requests ?? row?.requestSummaries ?? []
  return reqs
    .map((r) => r.companyName)
    .filter(Boolean)
    .join(', ') || '—'
}

function generatedRequestIds(row: ClaimCaseRecord): number[] {
  return (row.requests ?? [])
    .filter((r) => r.generated || r.status === 'generated' || r.status === 'downloaded')
    .map((r) => r.id)
}

describe('claim reclaim modal helpers', () => {
  const row: ClaimCaseRecord = {
    id: 1,
    gaId: 1,
    customerId: 2,
    createdBy: 'u',
    entryType: 'new',
    sourceCaseId: null,
    sourceRequestId: null,
    customerClaimRequestId: null,
    status: 'generated',
    commonData: {} as never,
    attachments: [{ id: 'a', source: 'upload', fileName: 'f', contentType: 'application/pdf', size: 1 }],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    appSubmittedAt: null,
    requests: [
      {
        id: 9,
        insuranceCompanyId: 1,
        companyName: 'A생명',
        companyType: 'life',
        status: 'generated',
        faxStatus: 'not_ready',
        downloadCount: 0,
        generated: true,
        companyOverrides: {},
      },
      {
        id: 10,
        insuranceCompanyId: 2,
        companyName: 'B화재',
        companyType: 'non_life',
        status: 'draft',
        faxStatus: 'not_ready',
        downloadCount: 0,
        generated: false,
        companyOverrides: {},
      },
    ],
  }

  it('summarizes original companies for modal', () => {
    expect(companyList(row)).toBe('A생명, B화재')
  })

  it('lists only generated insurers for resend-same', () => {
    expect(generatedRequestIds(row)).toEqual([9])
  })
})