import { describe, expect, it } from 'vitest'

/**
 * 서버 resolvePlacementStampText 와 동일한 ISO/datetime-local 입력 형식을 UI에서도 쓴다.
 */
function splitDatetimeLocalInput(value: string) {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/)
  if (!iso) return null
  return {
    year: iso[1],
    month: iso[2],
    day: iso[3],
    hour: iso[4] ?? '00',
    minute: iso[5] ?? '00',
  }
}

describe('datetime-local 폼 값 → segments 파트', () => {
  it('2025-12-02T14:35 형식', () => {
    const parts = splitDatetimeLocalInput('2025-12-02T14:35')
    expect(parts).toEqual({
      year: '2025',
      month: '12',
      day: '02',
      hour: '14',
      minute: '35',
    })
  })
})