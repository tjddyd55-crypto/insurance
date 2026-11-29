import { describe, expect, it } from 'vitest'
import { buildReviewRows, formatExcludedHoliday, isReviewDuplicate, reviewStatusBadges, selectedReviewInputs, toggleAllReviewRows } from './educationReview'

const date = '2026-12-03'
const common = { date, day: 3, instructor: '', reviewReasons: [] }
const contents = [
  { ...common, title: '교육', index: 0, duplicate: false },
  { ...common, title: '기존 교육', index: 1, duplicate: true },
  { ...common, date: '', title: '날짜 미확정', index: 2, duplicate: false, reviewReasons: ['날짜 확인'] },
]

describe('교육일정 검토 표', () => {
  it('중복과 미확정 행을 기본 선택에서 제외하고 이유를 표시한다', () => {
    const rows = buildReviewRows(contents)
    expect(rows.map((row) => row.selected)).toEqual([true, false, false])
    expect(rows[2].reviewReasons).toEqual(['날짜 확인'])
    expect(selectedReviewInputs(rows)).toEqual([{ date, title: '교육', instructor: '' }])
  })

  it('편집으로 중복이 해소되면 다시 선택할 수 있고 제외한 행은 일괄등록에서 빠진다', () => {
    const [original, duplicate, unresolved] = buildReviewRows(contents)
    expect(isReviewDuplicate({ ...duplicate, title: '기존   교육 ' })).toBe(true)
    const edited = { ...duplicate, instructor: '추가 강사' }
    expect(isReviewDuplicate(edited)).toBe(false)
    const manual = { ...edited, id: -1, title: '직접 추가' }
    const rows = toggleAllReviewRows([original, edited, unresolved, manual], true)
    expect(rows.map((row) => row.selected)).toEqual([true, true, false, true])
    expect(selectedReviewInputs(rows.filter((row) => row.id !== original.id))).toHaveLength(2)
    expect(selectedReviewInputs(toggleAllReviewRows(rows, false))).toEqual([])
  })

  it('검토 배지는 실제 이슈가 있을 때만 표시한다', () => {
    const [ok, duplicate, missingDate] = buildReviewRows(contents)
    expect(reviewStatusBadges(ok)).toEqual([])
    expect(reviewStatusBadges(duplicate).map((item) => item.label)).toEqual(['중복 일정'])
    expect(reviewStatusBadges(missingDate).map((item) => item.label)).toEqual(['날짜 확인 필요'])
    expect(reviewStatusBadges({
      ...ok,
      title: '',
      instructor: '',
      reviewReasons: ['강사 확인'],
    }).map((item) => item.label)).toEqual(['필수값 누락', '강사 확인 필요'])
  })

  it('공휴일 제외 안내는 월일+이름으로 짧게 만든다', () => {
    expect(formatExcludedHoliday({ date: '2026-12-25', text: '성탄절' })).toBe('12월 25일 성탄절')
  })
})
