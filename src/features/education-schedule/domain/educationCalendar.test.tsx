import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EducationMonth } from '../api/educationScheduleApi'
import { EducationScheduleCalendar, EducationScheduleDay } from '../components/EducationScheduleCalendar'
import { buildEducationCalendar } from './educationCalendar'

const data: EducationMonth = {
  month: '2026-12',
  canCreate: false,
  canSelectScope: false,
  readScopes: [],
  writeScopes: [],
  selectedScope: null,
  holidays: [{ date: '2026-12-25', name: '성탄절' }],
  schedules: [
    { id: 'one', date: '2026-12-03', title: '교육기관', instructor: '교육강사', publicScope: 'BRANCH', scopeId: 1, canEdit: false, canDelete: false },
    { id: 'two', date: '2026-12-03', title: '정례조회', instructor: '', publicScope: 'GROUP_COMMON', scopeId: 1, canEdit: false, canDelete: false },
  ],
}

describe('교육일정 달력', () => {
  it('일~토 순서로 정렬하고 같은 날짜의 일정을 모두 표시한다', () => {
    const cells = buildEducationCalendar(data, true)
    expect(cells).toHaveLength(35)
    expect(cells[0]).toMatchObject({ date: '2026-11-29', inMonth: false, tone: 'sun' })
    expect(cells[2]).toMatchObject({ date: '2026-12-01', day: 1, inMonth: true })
    expect(cells[6]).toMatchObject({ date: '2026-12-05', tone: 'sat' })
    expect(cells.find((cell) => cell.date === '2026-12-03')?.schedules.map((row) => row.id)).toEqual(['one', 'two'])
    expect(cells.find((cell) => cell.date === '2026-12-25')).toMatchObject({ holiday: '성탄절', tone: 'holiday', schedules: [] })
    expect(cells.at(-1)).toMatchObject({ date: '2027-01-02', inMonth: false })
    expect(buildEducationCalendar({ ...data, month: '2026-08' }, true)).toHaveLength(42)
    expect(buildEducationCalendar({ ...data, month: '2026-02' }, true)).toHaveLength(28)
  })

  it('PC는 셀 안에 제목과 강사를 표시하고 모바일은 선택 날짜 목록에 두 항목을 표시한다', () => {
    const props = { data, selectedDate: '2026-12-03', onDate: () => {}, onSchedule: () => {} }
    const pc = renderToStaticMarkup(<EducationScheduleCalendar {...props} variant="pc" />)
    expect(pc).toContain('<span>교육기관</span><span>교육강사</span>')
    expect(pc).toContain('<span>정례조회</span></button>')
    expect(pc).toContain('data-tone="holiday"')
    const mobile = renderToStaticMarkup(<EducationScheduleCalendar {...props} variant="mobile" />)
    expect(mobile).toContain('2026-12-03 교육 2건')
    expect(mobile).not.toContain('교육강사')
    const day = renderToStaticMarkup(<EducationScheduleDay {...props} />)
    expect(day).toContain('교육강사')
    expect(day).toContain('정례조회')
  })
})
