import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { EducationMonth } from '../api/educationScheduleApi'
import { buildEducationCalendar } from '../domain/educationCalendar'

const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })

const printCss = `
  #education-print-root {
    --education-print-height: 193mm;
    position: fixed; top: 0; left: -10000px; width: 280mm; height: var(--education-print-height);
    color: #000; background: #fff; font-family: Arial, "Malgun Gothic", sans-serif;
  }
  .education-print-sheet {
    display: grid; grid-template-rows: auto 1fr;
    width: 100%; min-height: calc(var(--education-print-height) - 2px);
    transform-origin: top left; font-size: 13px; line-height: 1.25;
  }
  .education-print-heading {
    display: flex; align-items: baseline; justify-content: flex-end;
    gap: 5mm; padding: 0 1mm 2mm; font-size: 24px; font-weight: bold;
  }
  .education-print-heading b { color: #f00; font-size: 57px; line-height: 1; }
  .education-print-sheet table {
    width: 100%; height: 100%; table-layout: fixed;
    border: 1px solid #aaa; border-collapse: separate; border-spacing: 0;
  }
  .education-print-sheet :is(th, td) + :is(th, td) { border-inline-start: 1px solid #aaa; }
  .education-print-sheet td { border-block-start: 1px solid #aaa; padding: 2px 3px 3px; vertical-align: top; }
  .education-print-sheet th { height: 24px; padding: 2px; background: #fff; font-size: 15px; text-align: center; }
  .education-print-sheet [data-tone="sun"], .education-print-sheet [data-tone="holiday"] { color: #d00; }
  .education-print-sheet [data-tone="sat"] { color: #00d; }
  .education-print-day { display: block; padding-bottom: 1px; }
  .education-print-entry { text-align: center; overflow-wrap: anywhere; }
  .education-print-entry + .education-print-entry { margin-top: 2px; }
  @media print {
    @page { size: A4 landscape; margin: 8mm; }
    html:has(#education-print-root), body:has(> #education-print-root) {
      margin: 0 !important; padding: 0 !important; height: auto !important;
      min-height: 0 !important; overflow: visible !important; background: white !important;
    }
    body > :not(#education-print-root) { display: none !important; }
    #education-print-root {
      position: relative; left: 0; margin-inline: auto; overflow: hidden;
      print-color-adjust: exact; -webkit-print-color-adjust: exact;
    }
    .education-print-sheet { position: absolute; top: 0; left: 0; }
  }
`

export function EducationSchedulePrint({ data, onDone, onOverflow }: {
  data: EducationMonth
  onDone: () => void
  onOverflow: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let cancelled = false
    let frame = 0
    window.addEventListener('afterprint', onDone)
    void document.fonts.ready.then(() => {
      if (cancelled) return
      frame = requestAnimationFrame(() => {
        if (!root.current || !sheet.current) return
        const scale = Math.min(1, (root.current.clientHeight - 2) / sheet.current.scrollHeight)
        if (scale * 13 < 9) {
          onOverflow()
          return
        }
        sheet.current.style.transform = `scale(${scale})`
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
  }, [onDone, onOverflow])

  const [year, month] = data.month.split('-')
  const cells = buildEducationCalendar(data, true)
  return createPortal(
    <div id="education-print-root" ref={root} aria-hidden="true">
      <style>{printCss}</style>
      <div className="education-print-sheet" ref={sheet}>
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
                  <td key={cell.date}>
                    {cell.inMonth && (
                      <>
                        <strong className="education-print-day" data-tone={cell.tone}>{cell.day}</strong>
                        {cell.schedules.map((item) => (
                          <div className="education-print-entry" key={item.id}>
                            <div>{item.title}</div>
                            {item.instructor && <div>{item.instructor}</div>}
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
