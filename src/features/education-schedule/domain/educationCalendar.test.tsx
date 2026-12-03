// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
    expect(buttons?.[0]?.querySelector('.education-item-title')?.textContent).toBe('교육기관')
    expect(buttons?.[0]?.querySelector('.education-item-instructor')?.textContent).toBe('교육강사')
    expect(date?.parentElement?.getAttribute('data-multi')).toBe('true')
    expect(host.querySelector('[data-date-cell="2026-12-01"], button[aria-label="2026-12-01"]')?.parentElement?.getAttribute('data-multi')).toBeNull()
    expect(host.querySelector('button[aria-label="2026-12-25 성탄절"]')?.getAttribute('data-tone')).toBe('holiday')
  })

  it('같은 날짜의 강조 교육만 색과 상태 문구를 표시한다', () => {
    const marked: EducationMonth = {
      ...data,
      schedules: [{ ...data.schedules[0], emphasis: 'important' }, { ...data.schedules[1], emphasis: 'highlight' }],
    }
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(
      <EducationScheduleCalendar data={marked} selectedDate="2026-12-03" onDate={noop} onSchedule={noop} variant="pc" />,
    )
    expect(host.querySelector('.education-cell[data-multi="true"]')?.getAttribute('data-emphasis')).toBeNull()
    expect(host.querySelector('.education-cell-item[data-emphasis="important"]')?.textContent).toContain('중요 ★')
    expect(host.querySelector('.education-cell-item[data-emphasis="highlight"]')?.textContent).toContain('강조')
    host.innerHTML = renderToStaticMarkup(
      <EducationScheduleCalendar data={{ ...marked, schedules: marked.schedules.slice(0, 1) }} selectedDate="2026-12-03" onDate={noop} onSchedule={noop} variant="mobile" />,
    )
    expect(host.querySelector('.education-cell[data-emphasis="important"]')).not.toBeNull()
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
          canCreate={false} error="" scope="" scopeOptions={null} aiDialog={null} chatPanel={null} onAdd={noop} onAi={noop}
          onMonth={noop} onToday={noop} onScope={noop} onPrint={noop} onRefresh={noop}
        />
      )
    }
    try {
      await act(() => root.render(<CalendarView />))
      const day = host.querySelector('.education-day')!
      expect(host.querySelector('button[aria-label="2026-12-03 교육 2건"]')).not.toBeNull()
      expect(host.querySelector('.education-calendar')?.textContent).toContain('교육강사')
      expect(host.querySelector('.education-calendar .education-item-instructor')?.textContent).toBe('교육강사')
      expect(day.getAttribute('data-multi')).toBe('true')
      expect(day.textContent).toContain('교육강사')
      expect(day.textContent).toContain('정례조회')
      expect(day.querySelector('.education-item-title')?.textContent).toBe('교육기관')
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
})

describe('교육일정 출력', () => {
  const fonts = Object.getOwnPropertyDescriptor(document, 'fonts')
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } })
    root = createRoot(document.createElement('div'))
  })

  afterEach(async () => {
    await act(() => root.unmount())
    if (fonts) Object.defineProperty(document, 'fonts', fonts)
    else Reflect.deleteProperty(document, 'fonts')
  })

  async function renderPrint(month: string) {
    const print = vi.spyOn(window, 'print').mockImplementation(noop)
    const onDone = vi.fn()
    const onOverflow = vi.fn()
    await act(() => root.render(<EducationSchedulePrint data={{ ...data, month }} onDone={onDone} onOverflow={onOverflow} />))
    const portal = document.querySelector<HTMLElement>('#education-print-root')!
    const sheet = portal.querySelector<HTMLElement>('.education-print-sheet')!
    return { print, onDone, onOverflow, portal, sheet, table: sheet.querySelector('table')! }
  }

  it.each([['2026-02', 4], ['2026-12', 5], ['2026-08', 6]])('%s 달력의 %i주를 출력 영역에 균등하게 배치한다', async (month, weeks) => {
    const { print, onDone, onOverflow, portal, sheet, table } = await renderPrint(month)
    const weekdays = Array.from(table.tHead!.rows[0].cells)
    const body = table.tBodies[0]
    expect(weekdays.map((day) => day.textContent)).toEqual(['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'])
    expect(weekdays[0].dataset.tone).toBe('sun')
    expect(weekdays[6].dataset.tone).toBe('sat')
    expect(body.rows).toHaveLength(weeks)
    expect(Array.from(body.rows, (row) => row.cells.length)).toEqual(Array(weeks).fill(7))
    expect(getComputedStyle(portal).boxSizing).toBe('border-box')
    const css = portal.querySelector('style')?.textContent
    expect(css).toContain('@page education-schedule { size: A4 landscape; margin: 8mm; }')
    expect(css).toMatch(/width: calc\(281mm - 2px\);\s*height: calc\(194mm - 2px\);/)
    expect(getComputedStyle(sheet).height).toBe('100%')
    const tableStyle = getComputedStyle(table)
    expect(tableStyle.boxSizing).toBe('border-box')
    expect(tableStyle.height).toBe('100%')
    expect(tableStyle.borderRightWidth).toBe('1px')
    expect(tableStyle.borderBottomWidth).toBe('1px')
    expect(getComputedStyle(body).gridAutoRows).toBe('minmax(0, 1fr)')
    expect(getComputedStyle(weekdays[0]).fontSize).toBe('18px')
    if (month === data.month) {
      expect(sheet.querySelector('header')?.textContent).toBe('2026 December12')
      expect(sheet.querySelector('.education-print-entry[data-tone="holiday"]')?.textContent).toBe('성탄절')
      expect(sheet.querySelector('.education-print-day[data-tone="holiday"]')?.textContent).toBe('25')
      expect(Array.from(sheet.querySelector('.education-print-entry')!.children, (line) => line.textContent))
        .toEqual(['교육기관', '교육강사'])
      expect(sheet.querySelector('.education-print-entry-title')?.textContent).toBe('교육기관')
      expect(sheet.querySelector('.education-print-entry-instructor')?.textContent).toBe('교육강사')
      expect(sheet.querySelector('.education-print-entry')?.closest('td')?.getAttribute('data-multi')).toBe('true')
      expect(css).toContain('border-inline-start: 2px solid #64748b')
      expect(css).not.toContain('border-top: 1px dashed')
      expect(css).not.toContain('border: 1px solid #b8bcc4')
      expect(sheet.querySelectorAll('.education-print-entry-instructor')).toHaveLength(1)
    }

    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(print).toHaveBeenCalledTimes(1)
    expect(onOverflow).not.toHaveBeenCalled()
    expect(getComputedStyle(sheet).fontSize).toBe('16px')
    window.dispatchEvent(new Event('afterprint'))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it.each([15, 8])('가장 빽빽한 셀이 %ipx에서 들어가는 경우 인쇄 여부를 결정한다', async (fittingFontSize) => {
    const { print, onOverflow, sheet, table } = await renderPrint(data.month)
    const cell = table.querySelector('.education-print-entry')!.closest('td')!
    // jsdom은 인쇄 레이아웃을 계산하지 않으므로 셀의 높이와 내용 높이를 모의한다.
    Object.defineProperties(cell, {
      clientHeight: { value: 120 },
      scrollHeight: { get: () => parseFloat(sheet.style.fontSize) > fittingFontSize ? 121 : 120 },
    })

    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    if (fittingFontSize === 15) {
      expect(print).toHaveBeenCalledTimes(1)
      expect(onOverflow).not.toHaveBeenCalled()
      expect(sheet.style.fontSize).toBe('15px')
    } else {
      expect(print).not.toHaveBeenCalled()
      expect(onOverflow).toHaveBeenCalledTimes(1)
      expect(sheet.style.fontSize).toBe('9px')
    }
  })
})
