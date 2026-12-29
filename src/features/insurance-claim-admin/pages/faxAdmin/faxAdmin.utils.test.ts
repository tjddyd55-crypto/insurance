import { describe, expect, it } from 'vitest'
import {
  computeTotalsParts,
  filterFaxAdminRows,
  formatFaxRowDateTime,
} from './faxAdmin.utils'
import type { FaxAdminRow } from './faxAdmin.types'

const row = (partial: Partial<FaxAdminRow> & Pick<FaxAdminRow, 'id' | 'status'>): FaxAdminRow => ({
  company: 'c',
  case_id: 1,
  ga_id: 1,
  actor: 'a',
  pages: 1,
  sent: 1,
  created_at: '2026-01-01T00:00:00Z',
  reason: '',
  estimated: '0',
  confirmed: '0',
  provider: 'telnyx',
  ...partial,
})

describe('faxAdmin.utils', () => {
  it('computeTotalsParts matches legacy join segments', () => {
    const parts = computeTotalsParts([
      row({ id: '1', status: 'SUCCESS' }),
      row({ id: '2', status: 'FAILED', pages: 2, sent: 0, estimated: '10', confirmed: null }),
    ])
    expect(parts.join(' · ')).toContain('2건')
    expect(parts.join(' · ')).toContain('성공 1')
    expect(parts.join(' · ')).toContain('확정 원가 미정')
  })

  it('filterFaxAdminRows matches actor, company, status label', () => {
    const rows = [
      row({ id: '1', status: 'SUCCESS', actor: 'alice', company: 'A사' }),
      row({ id: '2', status: 'FAILED', actor: 'bob', company: 'B사' }),
    ]
    expect(filterFaxAdminRows(rows, 'bob')).toHaveLength(1)
    expect(filterFaxAdminRows(rows, '성공')).toHaveLength(1)
    expect(filterFaxAdminRows(rows, 'B사')).toHaveLength(1)
  })

  it('formatFaxRowDateTime uses Asia/Seoul 24h clock', () => {
    expect(formatFaxRowDateTime('2026-01-15T03:30:00.000Z')).toBe('2026-01-15 12:30')
  })
})