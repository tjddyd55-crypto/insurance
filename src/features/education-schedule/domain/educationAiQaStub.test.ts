import { describe, expect, it } from 'vitest'
import { buildEducationAiQaAnalysis, readEducationAiQaMode } from './educationAiQaStub'

describe('교육일정 AI 업로드 QA 스텁', () => {
  it('Production 호스트에서는 쿼리가 있어도 활성화되지 않는다', () => {
    expect(readEducationAiQaMode('?eduAiQa=31', 'onefc.platform-assets.com')).toBeNull()
    expect(readEducationAiQaMode('?eduAiQa=31', 'insurance-production-7bd8.up.railway.app')).toBeNull()
    expect(readEducationAiQaMode('?eduAiQa=31', 'insurance-dev.up.railway.app')).toBe('31')
    expect(readEducationAiQaMode('?eduAiQa=fail', 'localhost')).toBe('fail')
  })

  it('요청한 건수와 공휴일·긴 제목·강사 없음·중복 행을 만든다', () => {
    const result = buildEducationAiQaAnalysis('31', '2026-12')
    expect(result.rows).toHaveLength(31)
    expect(result.excluded).toEqual([{ date: '2026-12-25', text: '성탄절', reason: 'holiday' }])
    expect(result.rows[2].instructor).toBe('')
    expect(result.rows[4].duplicate).toBe(true)
    expect(result.rows[30].title.length).toBeGreaterThan(30)
    expect(result.needsYearMonthConfirm).toBe(false)
  })
})
