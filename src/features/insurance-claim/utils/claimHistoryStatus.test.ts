import { describe, expect, it } from 'vitest'
import {
  CLAIM_HISTORY_STATE_LABELS,
  claimHistoryAction,
  claimHistoryCanReclaim,
  claimHistoryHasFinalPdf,
  claimHistoryPrimaryHref,
  claimHistoryStateBadgeClass,
  deriveClaimHistoryState,
} from './claimHistoryStatus'

describe('deriveClaimHistoryState', () => {
  it('보험사 미선택 초안은 case status 로 판단한다', () => {
    expect(
      deriveClaimHistoryState({ statuses: [], faxStatuses: [], caseStatus: 'draft' }),
    ).toBe('writing')
    expect(
      deriveClaimHistoryState({ statuses: [], faxStatuses: [], caseStatus: 'ready' }),
    ).toBe('written')
  })

  it('모든 요청이 팩스 전송 완료면 fax_sent', () => {
    expect(
      deriveClaimHistoryState({
        statuses: ['fax_sent', 'fax_sent'],
        faxStatuses: ['sent', 'sent'],
      }),
    ).toBe('fax_sent')
    expect(
      deriveClaimHistoryState({
        statuses: ['fax_sent', 'generated'],
        faxStatuses: ['not_ready', 'sent'],
      }),
    ).toBe('fax_sent')
  })

  it('전송 중·실패 상태를 구분한다', () => {
    expect(
      deriveClaimHistoryState({
        statuses: ['fax_ready', 'generated'],
        faxStatuses: ['sending', 'not_ready'],
      }),
    ).toBe('fax_sending')
    expect(
      deriveClaimHistoryState({
        statuses: ['fax_ready', 'generated'],
        faxStatuses: ['failed', 'not_ready'],
      }),
    ).toBe('fax_failed')
  })

  it('PDF 생성 계열은 작성완료', () => {
    expect(
      deriveClaimHistoryState({
        statuses: ['generated', 'draft'],
        faxStatuses: ['not_ready', 'pending'],
      }),
    ).toBe('written')
    expect(
      deriveClaimHistoryState({
        statuses: ['downloaded', 'fax_ready'],
        faxStatuses: ['pending', 'pending'],
      }),
    ).toBe('written')
  })

  it('진행 중 작성은 writing', () => {
    expect(
      deriveClaimHistoryState({
        statuses: ['draft', 'signature_pending'],
        faxStatuses: ['not_ready', 'not_ready'],
      }),
    ).toBe('writing')
  })

  it('팩스 흔적 없이 잠긴 케이스는 보수적으로 written', () => {
    expect(
      deriveClaimHistoryState({
        statuses: ['ready', 'signature_pending'],
        faxStatuses: ['not_ready', 'pending'],
        caseEditable: false,
      }),
    ).toBe('written')
  })
})

describe('claimHistoryHasFinalPdf', () => {
  it('generated 계열 status 면 true', () => {
    expect(claimHistoryHasFinalPdf(['draft', 'generated'])).toBe(true)
    expect(claimHistoryHasFinalPdf(['draft', 'ready'])).toBe(false)
  })
})

describe('claimHistoryAction', () => {
  it.each([
    ['writing', false, '이어서 작성', 'edit'],
    ['written', false, '이어서 작성', 'edit'],
    ['written', true, '팩스 전송', 'edit'],
    ['fax_sending', true, '상태 확인', 'detail'],
    ['fax_failed', true, '재전송', 'detail'],
    ['fax_sent', true, '재전송', 'detail'],
  ] as const)('state %s hasFinalPdf %s → %s (%s)', (state, hasFinalPdf, label, target) => {
    expect(claimHistoryAction(state, { hasFinalPdf })).toEqual({ label, target })
  })
})

describe('claimHistoryPrimaryHref', () => {
  it('케이스·요청 경로를 구분한다', () => {
    expect(claimHistoryPrimaryHref('edit', { id: 1, caseId: 10 })).toBe(
      '/insurance-claim/cases/10',
    )
    expect(claimHistoryPrimaryHref('detail', { id: 1, caseId: 10 })).toBe(
      '/insurance-claim/cases/10/detail',
    )
    expect(claimHistoryPrimaryHref('detail', { id: 99, caseId: null })).toBe(
      '/insurance-claim/requests/99',
    )
  })
})

describe('claimHistoryCanReclaim', () => {
  it('작성중이 아니면 재청구 가능', () => {
    expect(claimHistoryCanReclaim('writing')).toBe(false)
    expect(claimHistoryCanReclaim('written')).toBe(true)
    expect(claimHistoryCanReclaim('fax_sent')).toBe(true)
  })
})

describe('labels and badge classes', () => {
  it('상태 라벨이 정의되어 있다', () => {
    expect(CLAIM_HISTORY_STATE_LABELS.writing).toBe('작성중')
    expect(CLAIM_HISTORY_STATE_LABELS.fax_sent).toBe('팩스 전송완료')
  })

  it('전송실패는 실패 배지 클래스를 쓴다', () => {
    expect(claimHistoryStateBadgeClass('fax_failed')).toContain('--failed')
    expect(claimHistoryStateBadgeClass('writing')).toContain('--draft')
  })
})
