import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { educationEmphasisLabel, type EducationMonth } from '../api/educationScheduleApi'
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
  .education-print-sheet table { border: 1px solid #d1d5db; background: #fff; }
  .education-print-sheet tbody { display: grid; grid-auto-rows: minmax(0, 1fr); }
  .education-print-sheet tr { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); align-items: stretch; }
  .education-print-sheet :is(th, td) + :is(th, td) { border-inline-start: 1px solid #d1d5db; }
  .education-print-sheet td { border-block-start: 1px solid #d1d5db; padding: var(--print-pad, 3px 4px); background: #fff; }
  .education-print-sheet th { padding: 4px 2px; background: #fff; color: #111827; font-size: 18px; text-align: center; }
  .education-print-sheet [data-tone="sun"], .education-print-sheet [data-tone="holiday"],
  .education-print-sheet .education-print-entry[data-tone="holiday"] { color: #d00; }
  .education-print-sheet [data-tone="sat"] { color: #00d; }
  .education-print-day { display: block; padding-bottom: 2px; text-align: start; }
  .education-print-entry {
    text-align: start; overflow-wrap: anywhere; word-wrap: break-word;
    border: 0; border-inline-start: 2px solid #64748b;
    padding-inline-start: var(--print-rail-gap, 6px);
    background: transparent;
  }
  .education-print-entry[data-emphasis="highlight"] { background: #fff9db; border-inline-start-color: #eab308; }
  .education-print-entry[data-emphasis="important"] { background: #e4fae8; border-inline-start-color: #16a34a; }
  .education-print-entry + .education-print-entry { margin-top: var(--print-event-gap, 8px); }
  .education-print-entry-title { font-weight: 700; color: #111827; }
  .education-print-entry-instructor {
    margin-top: var(--print-title-gap, 2px); padding-top: 0; border: 0;
    font-size: 0.9em; color: #4b5563; font-weight: 400;
  }
  .education-print-entry[data-tone="holiday"] {
    border: 0; padding-inline-start: 0; margin-top: 2px; color: #d00; font-weight: 500;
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
        const spacingSteps = [
          { eventGap: '8px', pad: '3px 4px', titleGap: '2px', railGap: '6px' },
          { eventGap: '5px', pad: '2px 3px', titleGap: '1px', railGap: '5px' },
          { eventGap: '3px', pad: '1px 2px', titleGap: '1px', railGap: '4px' },
          { eventGap: '2px', pad: '1px 2px', titleGap: '0px', railGap: '3px' },
        ]
        const applySpacing = (step: typeof spacingSteps[number]) => {
          sheet.style.setProperty('--print-event-gap', step.eventGap)
          sheet.style.setProperty('--print-pad', step.pad)
          sheet.style.setProperty('--print-title-gap', step.titleGap)
          sheet.style.setProperty('--print-rail-gap', step.railGap)
        }
        let fontSize = printFontSize
        let spacingIndex = 0
        sheet.style.fontSize = `${fontSize}px`
        applySpacing(spacingSteps[0])
        while (cells.some((cell) => overflows(cell))) {
          if (spacingIndex < spacingSteps.length - 1) {
            spacingIndex += 1
            applySpacing(spacingSteps[spacingIndex])
            continue
          }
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
                          <div className="education-print-entry" key={item.id} data-emphasis={item.emphasis ?? 'normal'}>
                            <div className="education-print-entry-title">{item.title}{educationEmphasisLabel(item.emphasis) ? ` · ${educationEmphasisLabel(item.emphasis)}` : ''}</div>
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
