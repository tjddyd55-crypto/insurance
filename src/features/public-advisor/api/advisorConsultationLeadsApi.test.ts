import { describe, expect, it } from 'vitest'

import {
  consultationLeadStatusBadgeModifier,
  consultationLeadStatusLabel,
  normalizeConsultationLeadStatus,
} from './advisorConsultationLeadsApi'

describe('consultation lead status SSOT', () => {
  it('maps legacy completed to checked for display', () => {
    expect(normalizeConsultationLeadStatus('completed')).toBe('checked')
    expect(consultationLeadStatusLabel('completed')).toBe('확인')
    expect(consultationLeadStatusBadgeModifier('completed')).toBe('checked')
  })

  it('uses 미확인 label for new', () => {
    expect(consultationLeadStatusLabel('new')).toBe('미확인')
    expect(consultationLeadStatusBadgeModifier('new')).toBe('new')
  })
})