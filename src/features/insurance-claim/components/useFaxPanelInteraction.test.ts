import { describe, expect, it } from 'vitest'
import { faxSendButtonLabel, shouldShowFaxSendButton } from './useFaxPanelInteraction'
import { locked, hasScheduledAutoRetry, type Doc } from './useFax'

function minimalDoc(overrides: Partial<Doc> = {}): Doc {
  return {
    company: '테스트',
    request: 1,
    pages: 5,
    revision: 'rev',
    recipient: '0212345678',
    ...overrides,
  }
}

describe('useFaxPanelInteraction helpers', () => {
  it('faxSendButtonLabel matches prior FaxPanel labels', () => {
    expect(faxSendButtonLabel(minimalDoc(), hasScheduledAutoRetry)).toBe('팩스 발송')
    expect(
      faxSendButtonLabel(
        minimalDoc({
          last: {
            id: '1',
            company: '테스트',
            request_id: 1,
            status: 'FAILED',
            sent: 0,
            pages: 5,
            reason: null,
            recipient: '',
            revision: 'rev',
            created_at: '',
            completed_at: null,
          },
        }),
        hasScheduledAutoRetry,
      ),
    ).toBe('재발송')
  })

  it('shouldShowFaxSendButton hides when locked unless auto-retry scheduled', () => {
    const inFlight = minimalDoc({
      last: {
        id: '1',
        company: '테스트',
        request_id: 1,
        status: 'SENDING',
        sent: 0,
        pages: 5,
        reason: null,
        recipient: '',
        revision: 'rev',
        created_at: '',
        completed_at: null,
      },
    })
    expect(shouldShowFaxSendButton(inFlight, false, locked, hasScheduledAutoRetry)).toBe(false)
    expect(shouldShowFaxSendButton(minimalDoc(), false, locked, hasScheduledAutoRetry)).toBe(true)
    expect(shouldShowFaxSendButton(minimalDoc(), true, locked, hasScheduledAutoRetry)).toBe(false)
  })
})