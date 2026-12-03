import { Button } from '../../../components/ui/Button'
import { educationEmphasisLabel, type EducationMonth, type EducationSchedule, type EducationEmphasis } from '../api/educationScheduleApi'
import { buildEducationCalendar } from '../domain/educationCalendar'

const KOREAN_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

type CalendarProps = {
  data: EducationMonth
  selectedDate: string
  onDate: (date: string) => void
  onSchedule: (schedule: EducationSchedule) => void
  variant: 'pc' | 'mobile'
}

export function EducationLectureLines({ title, instructor, emphasis }: { title: string; instructor?: string | null; emphasis?: EducationEmphasis }) {
  const label = educationEmphasisLabel(emphasis)
  return (
    <>
      {label && <span className="education-emphasis-tag" data-emphasis={emphasis}>{label}</span>}
      <span className="education-item-title">{title}</span>
      {instructor ? <span className="education-item-instructor">{instructor}</span> : null}
    </>
  )
}

export function EducationScheduleCalendar({ data, selectedDate, onDate, onSchedule, variant }: CalendarProps) {
  const cells = buildEducationCalendar(data, true)
  return (
    <div className="education-calendar" aria-label="월간 교육일정">
      {KOREAN_WEEKDAYS.map((label, index) => (
        <div className="education-weekday" data-tone={index === 0 ? 'sun' : index === 6 ? 'sat' : ''} key={label}>{label}</div>
      ))}
      {cells.map((cell) => (
        <div
          key={cell.date}
          className="education-cell"
          data-selected={selectedDate === cell.date}
          data-in-month={cell.inMonth}
          data-emphasis={cell.inMonth && cell.schedules.length === 1 ? cell.schedules[0].emphasis ?? 'normal' : undefined}
          data-multi={cell.inMonth && cell.schedules.length > 1 ? 'true' : undefined}
        >
          {cell.inMonth && (
            <>
              <Button
                className="education-cell-date"
                variant="action"
                data-tone={cell.tone}
                aria-label={`${cell.date}${cell.holiday ? ` ${cell.holiday}` : ''}${variant === 'mobile' && cell.schedules.length ? ` 교육 ${cell.schedules.length}건` : ''}`}
                aria-pressed={selectedDate === cell.date}
                onClick={() => onDate(cell.date)}
              >
                {cell.day}
              </Button>
              {cell.holiday && <div className="education-holiday">{cell.holiday}</div>}
              {cell.schedules.map((item) => (
                <Button
                  className="education-cell-item"
                  data-emphasis={item.emphasis ?? 'normal'}
                  key={item.id}
                  variant="action"
                  onClick={() => onSchedule(item)}
                  title={[item.title, item.instructor].filter(Boolean).join('\n')}
                >
                  <EducationLectureLines title={item.title} instructor={item.instructor} emphasis={item.emphasis} />
                </Button>
              ))}
            </>
          )}
        </div>
      ))}
    </div>
  )
}

export function EducationScheduleDay({ data, selectedDate, onSchedule }: Pick<CalendarProps, 'data' | 'selectedDate' | 'onSchedule'>) {
  const items = data.schedules.filter((schedule) => schedule.date === selectedDate)
  const holiday = data.holidays.find((item) => item.date === selectedDate)
  return (
    <section className="education-day" aria-label="선택한 날짜의 교육일정" data-multi={items.length > 1 ? 'true' : undefined}>
      <h2><time dateTime={selectedDate}>{Number(selectedDate.slice(5, 7))}월 {Number(selectedDate.slice(-2))}일</time></h2>
      {holiday && <p className="education-holiday">{holiday.name}</p>}
      {items.length === 0 && <p>교육일정이 없습니다.</p>}
      {items.length > 0 && (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Button variant="action" data-emphasis={item.emphasis ?? 'normal'} onClick={() => onSchedule(item)}>
                <EducationLectureLines title={item.title} instructor={item.instructor} emphasis={item.emphasis} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
