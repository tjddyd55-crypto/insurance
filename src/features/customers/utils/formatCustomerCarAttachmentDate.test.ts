import { describe, expect, it } from 'vitest'
import { formatCustomerCarAttachmentDate } from './formatCustomerCarAttachmentDate'

describe('formatCustomerCarAttachmentDate', () => {
  it('renders a full KST date instead of the first token of a spaced datetime', () => {
    // 2026-12-01 05:28:00 UTC = 2026-12-01 14:28 KST
    expect(formatCustomerCarAttachmentDate('2026-12-01T05:28:00.000Z')).toBe('2026.12.01')
  })

  it('returns a dash when the value is empty', () => {
    expect(formatCustomerCarAttachmentDate('')).toBe('—')
    expect(formatCustomerCarAttachmentDate(null)).toBe('—')
  })
})
