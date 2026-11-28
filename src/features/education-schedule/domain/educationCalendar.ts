import { scheduleDayTone } from '../../schedule/domain/koreanHolidays'
import { monthCells } from '../../schedule/domain/scheduleRange'
import type { EducationMonth } from '../api/educationScheduleApi'

export function buildEducationCalendar(data: EducationMonth, trimEmptyWeeks = false) {
  const holidays = new Map(data.holidays.map((item) => [item.date, item.name]))
  const schedulesByDate = new Map<string, EducationMonth['schedules']>()
  for (const schedule of data.schedules) {
    const day = schedulesByDate.get(schedule.date) ?? []
    day.push(schedule)
    schedulesByDate.set(schedule.date, day)
  }
  const cells = monthCells(`${data.month}-01`).map(({ date, inMonth }) => ({
    date,
    inMonth,
    day: Number(date.slice(-2)),
    tone: holidays.has(date) ? 'holiday' : scheduleDayTone(date, 'none'),
    holiday: inMonth ? holidays.get(date) : undefined,
    schedules: inMonth ? schedulesByDate.get(date) ?? [] : [],
  }))
  if (!trimEmptyWeeks) return cells
  const lastDayIndex = cells.map((cell) => cell.inMonth).lastIndexOf(true)
  return cells.slice(0, Math.ceil((lastDayIndex + 1) / 7) * 7)
}
