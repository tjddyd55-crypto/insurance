// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EducationMonth } from '../api/educationScheduleApi'
import { EducationScheduleCalendar } from '../components/EducationScheduleCalendar'
import { EducationSchedulePrint } from '../components/EducationSchedulePrint'
import EducationScheduleMobileView from '../pages/education-schedule/EducationScheduleMobileView'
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

const noop = () => {}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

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

  it('PC는 같은 셀의 날짜와 개별 일정을 버튼으로 유지하고 제목과 강사를 별도 줄에 표시한다', () => {
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(
      <EducationScheduleCalendar data={data} selectedDate="2026-12-03" onDate={noop} onSchedule={noop} variant="pc" />,
    )
    const date = host.querySelector('button[aria-label="2026-12-03"]')
    expect(date?.getAttribute('aria-pressed')).toBe('true')
    const buttons = date?.parentElement?.querySelectorAll('button.education-cell-item')
    expect(Array.from(buttons ?? [], (button) => Array.from(button.children, (line) => line.textContent)))
      .toEqual([['교육기관', '교육강사'], ['정례조회']])
    expect(host.querySelector('button[aria-label="2026-12-25 성탄절"]')?.getAttribute('data-tone')).toBe('holiday')
  })

  it('모바일에서 공휴일을 선택하면 상세에 공휴일명이 표시되고 교육일정에는 포함되지 않는다', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const host = document.createElement('div')
    const root = createRoot(host)
    function CalendarView() {
      const [selectedDate, onDate] = useState('2026-12-03')
      return (
        <EducationScheduleMobileView
          month={data.month} data={data} selectedDate={selectedDate} onDate={onDate} onSchedule={noop}
          canCreate={false} error="" scope="" scopeOptions={null} aiDialog={null} onAdd={noop} onAi={noop}
          onMonth={noop} onToday={noop} onScope={noop} onPrint={noop} onRefresh={noop}
        />
      )
    }
    try {
      await act(() => root.render(<CalendarView />))
      const day = host.querySelector('.education-day')!
      expect(host.querySelector('button[aria-label="2026-12-03 교육 2건"]')).not.toBeNull()
      expect(host.querySelector('.education-calendar')?.textContent).not.toContain('교육강사')
      expect(day.textContent).toContain('교육강사')
      expect(day.textContent).toContain('정례조회')
      expect(day.querySelector('.education-holiday')).toBeNull()

      const holiday = host.querySelector<HTMLButtonElement>('button[aria-label="2026-12-25 성탄절"]')!
      await act(() => holiday.click())
      expect(holiday.getAttribute('aria-pressed')).toBe('true')
      expect(day.querySelector('.education-holiday')?.textContent).toBe('성탄절')
      expect(day.textContent).toContain('교육일정이 없습니다.')
      expect(day.querySelector('button')).toBeNull()
    } finally {
      await act(() => root.unmount())
    }
  })

  it.each([['2026-02', 4], ['2026-12', 5], ['2026-08', 6]])('출력 표의 %s 달력에 %i주를 모두 배치한다', async (month, weeks) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    const fonts = Object.getOwnPropertyDescriptor(document, 'fonts')
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } })
    const root = createRoot(document.createElement('div'))
    const print = vi.spyOn(window, 'print').mockImplementation(noop)
    const onOverflow = vi.fn()
    try {
      await act(() => root.render(<EducationSchedulePrint data={{ ...data, month }} onDone={noop} onOverflow={onOverflow} />))
      const portal = document.querySelector<HTMLElement>('#education-print-root')!
      const sheet = portal.querySelector<HTMLElement>('.education-print-sheet')!
      const table = sheet.querySelector('table')!
      expect(table.tHead?.rows[0].cells).toHaveLength(7)
      expect(table.tBodies[0].rows).toHaveLength(weeks)
      expect(Array.from(table.tBodies[0].rows, (row) => row.cells.length)).toEqual(Array(weeks).fill(7))
      expect(getComputedStyle(table).borderRightWidth).toBe('1px')
      expect(getComputedStyle(table).height).toBe('100%')
      if (month === data.month) {
        expect(sheet.querySelector('header')?.textContent).toBe('2026 December12')
        expect(sheet.querySelector('.education-print-entry[data-tone="holiday"]')?.textContent).toBe('성탄절')
      }

      // jsdom은 인쇄 레이아웃을 계산하지 않으므로 한 페이지에 맞는 높이를 제공한다.
      Object.defineProperty(portal, 'clientHeight', { value: 729 })
      Object.defineProperty(sheet, 'scrollHeight', { value: 727 })
      vi.advanceTimersToNextFrame()
      vi.advanceTimersToNextFrame()
      expect(print).toHaveBeenCalledTimes(1)
      expect(onOverflow).not.toHaveBeenCalled()
    } finally {
      await act(() => root.unmount())
      if (fonts) Object.defineProperty(document, 'fonts', fonts)
      else Reflect.deleteProperty(document, 'fonts')
    }
  })
})
