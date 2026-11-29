import AppDateInput from '../../../components/common/AppDateInput'
import FormInput from '../../../components/form/FormInput'
import { Badge } from '../../../components/ui/Badge'
import {
  canRegisterRow,
  isReviewDuplicate,
  reviewStatusBadges,
  toggleAllReviewRows,
  type ReviewRow,
} from '../domain/educationReview'

type Props = {
  variant: 'pc' | 'mobile'
  rows: ReviewRow[]
  disabled: boolean
  onChange: (rows: ReviewRow[]) => void
}

export default function EducationScheduleReviewRows({ variant, rows, disabled, onChange }: Props) {
  const selectable = rows.filter((row) => canRegisterRow(row) && !isReviewDuplicate(row))
  const allSelected = selectable.length > 0 && selectable.every((row) => row.selected)
  const selectAll = (
    <FormInput
      type="checkbox"
      aria-label="등록할 수 있는 중복 후보 이외의 일정 전체 선택"
      disabled={disabled || !selectable.length}
      checked={allSelected}
      onChange={(event) => onChange(toggleAllReviewRows(rows, event.target.checked))}
    />
  )

  const fields = (row: ReviewRow, index: number) => {
    const fieldLabel = (label: string) => `${index + 1}행 ${label}`
    const update = (values: Partial<ReviewRow>) => {
      onChange(rows.map((current) => current.id === row.id ? { ...current, ...values } : current))
    }
    const badges = reviewStatusBadges(row)
    return {
      select: (
        <FormInput
          type="checkbox"
          aria-label={fieldLabel('선택')}
          checked={row.selected}
          disabled={disabled}
          onChange={(event) => update({ selected: event.target.checked })}
        />
      ),
      date: disabled && !row.date
        ? <span>{row.day ? `${row.day}일` : '날짜 확인 필요'}</span>
        : <AppDateInput aria-label={fieldLabel('날짜')} value={row.date} disabled={disabled} onChange={(date) => update({ date })} />,
      title: <FormInput aria-label={fieldLabel('교육기관/제목')} value={row.title} maxLength={160} disabled={disabled} onChange={(event) => update({ title: event.target.value })} />,
      instructor: <FormInput aria-label={fieldLabel('강사')} value={row.instructor} maxLength={100} disabled={disabled} onChange={(event) => update({ instructor: event.target.value })} />,
      info: badges.length ? (
        <div className="education-review-badges">
          {badges.map((badge) => (
            <Badge key={badge.key} variant={badge.variant === 'danger' ? 'danger' : 'neutral'}>{badge.label}</Badge>
          ))}
        </div>
      ) : null,
    }
  }

  const selectAllBar = (
    <label className="education-select-all">{selectAll} 전체 선택</label>
  )

  if (variant === 'mobile') {
    return (
      <>
        {selectAllBar}
        <ul className="education-review-list">
          {rows.map((row, index) => {
            const field = fields(row, index)
            return (
              <li key={row.id}>
                <div className="education-review-list-actions"><label>{field.select} 선택</label></div>
                <label>날짜{field.date}</label>
                <label>교육기관/제목{field.title}</label>
                <label>강사{field.instructor}</label>
                {field.info}
              </li>
            )
          })}
        </ul>
      </>
    )
  }

  return (
    <>
      {selectAllBar}
      <table className="education-review-table">
        <thead>
          <tr>
            <th scope="col">선택</th>
            <th scope="col">날짜</th>
            <th scope="col">교육기관/제목</th>
            <th scope="col">강사</th>
            <th scope="col">검토</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const field = fields(row, index)
            return (
              <tr key={row.id} data-review-row={index + 1}>
                <td>{field.select}</td>
                <td>{field.date}</td>
                <td>{field.title}</td>
                <td>{field.instructor}</td>
                <td>{field.info}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}
