import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  duplicateSuccessConfirm,
  estimateCostLabel,
  formatRecipient,
  hasScheduledAutoRetry,
  labels,
  needsConfirmDuplicateForLast,
  riskyDuplicateConfirm,
  scheduledRetryLabel,
} from './useFax'

const faxRoutesSource = readFileSync(
  fileURLToPath(new URL('../../../../server/fax/routes.js', import.meta.url)),
  'utf8',
)

describe('useFax helpers', () => {
  it('case fax history response includes provider_status for doc.last guards', () => {
    const historySelect = faxRoutesSource.match(
      /SELECT[\s\S]*?FROM fax_jobs j[\s\S]*?WHERE j\.case_id=\$1/s,
    )?.[0]
    expect(historySelect).toBeTruthy()
    expect(historySelect).toContain('j.provider_status')
  })

  it('uses accessibility-oriented status chip labels', () => {
    expect(labels.SUCCESS).toBe('성공')
    expect(labels.SENDING).toBe('전송중')
    expect(labels.UNKNOWN).toBe('확인 필요')
  })

  it('estimateCostLabel shows fee hint when cost is not confirmed', () => {
    expect(estimateCostLabel(3, 100, false)).toBe('요금 확인 필요')
    expect(estimateCostLabel(3, 100, true)).toBe('예상 300원')
  })

  it('estimateCostLabel shows fee hint when unit is zero or missing', () => {
    expect(estimateCostLabel(3, 0, true)).toBe('요금 확인 필요')
    expect(estimateCostLabel(3, -1, true)).toBe('요금 확인 필요')
    expect(estimateCostLabel(3, undefined, true)).toBe('요금 확인 필요')
  })

  it('formatRecipient formats Korean fax numbers', () => {
    expect(formatRecipient('05044789523')).toBe('0504-478-9523')
    expect(formatRecipient('02-123-4567')).toBe('02-123-4567')
    expect(formatRecipient('0212345678')).toBe('02-1234-5678')
    expect(formatRecipient('0311234567')).toBe('031-123-4567')
    expect(formatRecipient('03112345678')).toBe('031-1234-5678')
    expect(formatRecipient('07012345678')).toBe('070-1234-5678')
    expect(formatRecipient('01012345678')).toBe('010-1234-5678')
  })

  it('duplicate success confirm message is fixed Korean copy', () => {
    expect(duplicateSuccessConfirm).toContain('이미 발송 완료')
  })

  it('risky duplicate confirm covers uncertain delivery cases', () => {
    expect(riskyDuplicateConfirm).toContain('보험사 수신 여부')
    expect(
      needsConfirmDuplicateForLast({
        id: 'j',
        company: 'c',
        request_id: 1,
        status: 'PARTIAL_SUCCESS',
        sent: 1,
        pages: 2,
        reason: null,
        recipient: '0212345678',
        revision: 'r',
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      }),
    ).toBe(true)
    expect(
      needsConfirmDuplicateForLast({
        id: 'j',
        company: 'c',
        request_id: 1,
        status: 'FAILED',
        provider_status: 'RESULT_UNKNOWN',
        sent: 0,
        pages: 2,
        reason: null,
        recipient: '0212345678',
        revision: 'r',
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      }),
    ).toBe(true)
  })

  it('hasScheduledAutoRetry detects queued future retry', () => {
    const future = new Date(Date.now() + 60_000).toISOString()
    expect(
      hasScheduledAutoRetry({
        id: 'j',
        company: 'c',
        request_id: 1,
        status: 'QUEUED',
        sent: 0,
        pages: 1,
        reason: null,
        recipient: '0212345678',
        revision: 'r',
        created_at: new Date().toISOString(),
        completed_at: null,
        next_retry_at: future,
      }),
    ).toBe(true)
  })

  it('scheduledRetryLabel formats retry time', () => {
    const future = new Date(Date.now() + 60_000).toISOString()
    const label = scheduledRetryLabel({
      id: 'j',
      company: 'c',
      request_id: 1,
      status: 'QUEUED',
      sent: 0,
      pages: 1,
      reason: null,
      recipient: '0212345678',
      revision: 'r',
      created_at: new Date().toISOString(),
      completed_at: null,
      next_retry_at: future,
    })
    expect(label).toMatch(/자동 재시도 예정/)
  })
})