import { describe, expect, it } from 'vitest'
import {
  CLAIM_FAX_GUIDANCE_TEXT,
  formatClaimFaxDisplay,
  showAdminFaxBlock,
  telHrefForPhone,
} from './claimCaseFaxUi'

describe('claimCaseFaxUi', () => {
  it('formats fax digits for display', () => {
    expect(formatClaimFaxDisplay('0212345678')).toBe('02-1234-5678')
  })

  it('builds tel href for mobile tap-to-call', () => {
    expect(telHrefForPhone('1588-0000')).toBe('tel:15880000')
  })

  it('shows admin fax block when admin number exists and not manual mode', () => {
    expect(showAdminFaxBlock('0212345678', false)).toBe(true)
    expect(showAdminFaxBlock('0212345678', true)).toBe(false)
    expect(showAdminFaxBlock(null, false)).toBe(false)
  })

  it('uses exact server guidance copy when no admin fax', () => {
    expect(CLAIM_FAX_GUIDANCE_TEXT).toBe(
      '보험회사 고객센터에 전화하여 보험금 청구용 팩스번호를 안내받아 주세요.',
    )
  })
})