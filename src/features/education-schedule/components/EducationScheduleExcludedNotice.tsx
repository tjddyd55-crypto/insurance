import { useState } from 'react'
import { formatExcludedHoliday } from '../domain/educationReview'

const COLLAPSE_AFTER = 3

type Props = {
  extractedCount: number
  excluded: { date: string; text: string }[]
}

export default function EducationScheduleExcludedNotice({ extractedCount, excluded }: Props) {
  const [open, setOpen] = useState(false)
  const labels = excluded.map(formatExcludedHoliday)
  const collapsed = !open && labels.length > COLLAPSE_AFTER
  const visible = collapsed ? labels.slice(0, COLLAPSE_AFTER) : labels

  return (
    <section className="education-review-notice" aria-label="분석 안내">
      <p>이미지 분석 완료 · 교육일정 {extractedCount}건</p>
      {labels.length ? (
        <p>
          공휴일 {labels.length}건 제외: {visible.join(', ')}
          {collapsed ? ` 외 ${labels.length - visible.length}건` : ''}
          {labels.length > COLLAPSE_AFTER ? (
            <>
              {' '}
              <button type="button" className="education-review-notice-toggle" onClick={() => setOpen((current) => !current)}>
                {open ? '접기' : '펼치기'}
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  )
}
