import { describe, expect, it } from 'vitest'
import { displayFaxStatusLabel } from './claimCaseHelpers'

describe('displayFaxStatusLabel', () => {
  it('does not show sent label when fax_status is not sent', () => {
    expect(displayFaxStatusLabel('not_ready')).not.toBe('발송 완료')
    expect(displayFaxStatusLabel('pending')).not.toBe('발송 완료')
    expect(displayFaxStatusLabel(undefined)).not.toBe('발송 완료')
  })

  it('shows sent only when fax_status is sent', () => {
    expect(displayFaxStatusLabel('sent')).toBe('발송 완료')
  })
})