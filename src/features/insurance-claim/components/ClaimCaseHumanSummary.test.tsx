// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ClaimCaseRecord } from '../api/claimCasesApi'
import ClaimCaseHumanSummary, { collectForbiddenInternalLabels } from './ClaimCaseHumanSummary'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

function minimalCase(claimData: Record<string, string> = {}): ClaimCaseRecord {
  return {
    id: 1,
    gaId: 1,
    customerId: 10,
    createdBy: null,
    entryType: 'new',
    sourceCaseId: null,
    sourceRequestId: null,
    customerClaimRequestId: null,
    status: 'draft',
    commonData: {
      insured: { name: '홍길동', ssn: '900101-1234567', phone: '010', address: '서울', job: '' },
      contractorMode: 'same',
      contractor: { name: '', ssn: '', phone: '' },
      beneficiaryMode: 'insured',
      beneficiary: { name: '', ssn: '', phone: '' },
      claimData: { claimType: 'disease', ...claimData },
      paymentData: { accountType: 'auto_debit' },
    },
    attachments: [],
    createdAt: '',
    updatedAt: '',
    appSubmittedAt: null,
    requests: [],
  }
}

describe('ClaimCaseHumanSummary internal field guard (t967)', () => {
  it('does not render internal mapping keys in DOM', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    act(() => {
      root.render(<ClaimCaseHumanSummary caseRecord={minimalCase({ claim_intake_new: 'Y' })} />)
    })
    const html = container.innerHTML
    expect(html.includes('claim_intake_new')).toBe(false)
    expect(html.includes('claim_type_other')).toBe(false)
    root.unmount()
    container.remove()
  })

  it('collectForbiddenInternalLabels flags internal keys only', () => {
    const keys = collectForbiddenInternalLabels(
      minimalCase({ claim_intake_new: '1', claim_type_other: 'x', description: 'ok' }).commonData,
    )
    expect(keys).toContain('claim_intake_new')
    expect(keys).toContain('claim_type_other')
    expect(keys).not.toContain('description')
  })
})