import { describe, expect, it } from 'vitest'
import {
  duplicateSuccessConfirm,
  estimateCostLabel,
  labels,
  scheduledRetryLabel,
} from './useFax'

describe('useFax helpers', () => {
  it('uses accessibility-oriented status chip labels', () => {
    expect(labels.SUCCESS).toBe('성공')
    expect(labels.SENDING).toBe('전송중')
    expect(labels.UNKNOWN).toBe('확인 필요')
  })

  it('estimateCostLabel shows fee hint when cost is not confirmed', () => {
    expect(estimateCostLabel(3, 100, false)).toBe('요금 확인 필요')
    expect(estimateCostLabel(3, 100, true)).toBe('예상 300원')
  })

  it('duplicate success confirm message is fixed Korean copy', () => {
    expect(duplicateSuccessConfirm).toContain('이미 발송 완료')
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