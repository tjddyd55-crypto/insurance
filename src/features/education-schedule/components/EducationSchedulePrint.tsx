import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { EducationMonth } from '../api/educationScheduleApi'
import { buildEducationCalendar } from '../domain/educationCalendar'

const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
const printFontSize = 16
const minPrintFontSize = 9

const printCss = `
  #education-print-root {
    /* A4 landscape minus 8mm margins and 2px for print rounding. */
    position: fixed; top: 0; left: -10000px; box-sizing: border-box;
    width: calc(281mm - 2px); height: calc(194mm - 2px);
    color: #000; background: #fff; font-family: Arial, "Malgun Gothic", sans-serif;
  }
  .education-print-sheet, .education-print-sheet table {
    display: grid; grid-template-rows: auto minmax(0, 1fr);
    box-sizing: border-box; width: 100%; height: 100%;
  }
  .education-print-sheet { font-size: ${printFontSize}px; line-height: 1.25; }
  .education-print-heading {
    display: flex; align-items: baseline; justify-content: flex-end;
    gap: 5mm; padding: 0 1mm 2mm; font-size: 24px; font-weight: bold;
  }
  .education-print-heading b { color: #f00; font-size: 57px; line-height: 1; }
  .education-print-sheet table { border: 1px solid #aaa; }
  .education-print-sheet tbody { display: grid; grid-auto-rows: minmax(0, 1fr); }
  .education-print-sheet tr { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .education-print-sheet :is(th, td) + :is(th, td) { border-inline-start: 1px solid #aaa; }
  .education-print-sheet td { border-block-start: 1px solid #aaa; padding: 2px 3px 3px; }
  .education-print-sheet th { padding: 4px 2px; background: #fff; font-size: 18px; text-align: center; }
  .education-print-sheet [data-tone="sun"], .education-print-sheet [data-tone="holiday"] { color: #d00; }
  .education-print-sheet [data-tone="sat"] { color: #00d; }
  .education-print-day { display: block; padding-bottom: 1px; }
  .education-print-entry { text-align: center; overflow-wrap: anywhere; word-wrap: break-word; }
  .education-print-entry + .education-print-entry { margin-top: 2px; }
  .education-print-entry-title { font-weight: 700; }
  .education-print-entry-instructor {
    margin-top: 1px; padding-top: 1px; border-top: 1px dashed #b8bcc4;
    font-size: 0.85em; color: #444; font-weight: 500;
  }
  .education-print-sheet td[data-multi="true"] .education-print-entry:not([data-tone="holiday"]) {
    border: 1px solid #b8bcc4; border-radius: 2px; padding: 1px 2px;
  }
  @media print {
    @page education-schedule { size: A4 landscape; margin: 8mm; }
    html:has(#education-print-root), body:has(> #education-print-root) {
      margin: 0 !important; padding: 0 !important; height: auto !important;
      min-height: 0 !important; overflow: visible !important; background: white !important;
    }
    body > :not(#education-print-root) { display: none !important; }
    #education-print-root {
      page: education-schedule; position: static; margin-inline: auto;
      print-color-adjust: exact; -webkit-print-color-adjust: exact;
    }
  }
`

export function EducationSchedulePrint({ data, onDone, onOverflow }: {
  data: EducationMonth
  onDone: () => void
  onOverflow: () => void
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let cancelled = false
    let frame = 0
    window.addEventListener('afterprint', onDone)
    void document.fonts.ready.then(() => {
      if (cancelled) return
      frame = requestAnimationFrame(() => {
        const sheet = sheetRef.current
        if (!sheet) return
        const cells = Array.from(sheet.querySelectorAll('td'))
        const overflows = (cell: HTMLElement) => {
          // overflow:visible reports scrollHeight == clientHeight, so measure with a scroll container.
          const previous = cell.style.overflow
          cell.style.overflow = 'auto'
          const next = cell.scrollHeight > cell.clientHeight
          cell.style.overflow = previous
          return next
        }
        let fontSize = printFontSize
        sheet.style.fontSize = `${fontSize}px`
        while (cells.some((cell) => overflows(cell))) {
          if (fontSize === minPrintFontSize) {
            onOverflow()
            return
          }
          fontSize -= 1
          sheet.style.fontSize = `${fontSize}px`
        }
        frame = requestAnimationFrame(() => {
          if (!cancelled) {
            try { window.print() } catch { onDone() }
          }
        })
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      window.removeEventListener('afterprint', onDone)
    }
  }, [data, onDone, onOverflow])

  const [year, month] = data.month.split('-')
  const cells = buildEducationCalendar(data, true)
  return createPortal(
    <div id="education-print-root" aria-hidden="true">
      <style>{printCss}</style>
      <div className="education-print-sheet" ref={sheetRef}>
        <header className="education-print-heading">
          <span>{year} {monthName.format(new Date(`${data.month}-01T00:00:00Z`))}</span>
          <b>{Number(month)}</b>
        </header>
        <table>
          <thead>
            <tr>{weekdays.map((day, index) => <th scope="col" data-tone={index === 0 ? 'sun' : index === 6 ? 'sat' : ''} key={day}>{day}</th>)}</tr>
          </thead>
          <tbody>
            {Array.from({ length: cells.length / 7 }, (_, week) => (
              <tr key={cells[week * 7].date}>
                {cells.slice(week * 7, week * 7 + 7).map((cell) => (
                  <td key={cell.date} data-multi={cell.inMonth && cell.schedules.length > 1 ? 'true' : undefined}>
                    {cell.inMonth && (
                      <>
                        <strong className="education-print-day" data-tone={cell.tone}>{cell.day}</strong>
                        {cell.schedules.map((item) => (
                          <div className="education-print-entry" key={item.id}>
                            <div className="education-print-entry-title">{item.title}</div>
                            {item.instructor ? <div className="education-print-entry-instructor">{item.instructor}</div> : null}
                          </div>
                        ))}
                        {cell.holiday && <div className="education-print-entry" data-tone="holiday">{cell.holiday}</div>}
                      </>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>,
    document.body,
  )
}
