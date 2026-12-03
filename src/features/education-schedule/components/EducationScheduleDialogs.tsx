import { useState } from 'react'
import AppDateInput from '../../../components/common/AppDateInput'
import { BaseDialog, DialogActions } from '../../../components/dialog'
import FormInput from '../../../components/form/FormInput'
import { Button } from '../../../components/ui/Button'
import { EDUCATION_EMPHASIS_OPTIONS, type ScheduleInput, type EducationSchedule, type EducationScope } from '../api/educationScheduleApi'
import { canRegisterRow } from '../domain/educationReview'
import { educationScheduleDetailRows } from '../domain/educationScheduleDetail'
import { useEducationDialogClose } from './useEducationDialogClose'

type EditDialogProps = {
  date: string
  item?: EducationSchedule
  scopes?: EducationScope[]
  onClose: () => void
  onSave: (row: ScheduleInput, id?: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

export function EducationScheduleEditDialog({ date, item, scopes = [], onClose, onSave, onDelete }: EditDialogProps) {
  const initial = { date, title: item?.title ?? '', instructor: item?.instructor ?? '', emphasis: item?.emphasis ?? 'normal' }
  const [row, setRow] = useState<ScheduleInput>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const editable = !item || item.canEdit
  const dirty = row.date !== initial.date || row.title !== initial.title || row.instructor !== initial.instructor || row.emphasis !== initial.emphasis
  const { close, confirmOnce, confirmDialog } = useEducationDialogClose(onClose, busy, dirty)
  const title = item ? (editable ? '교육일정 수정' : '교육일정 상세') : '교육일정 등록'
  const setValue = (key: 'date' | 'title' | 'instructor', value: string) => {
    setRow((current) => ({ ...current, [key]: value }))
  }

  const perform = async (action: () => Promise<void>) => {
    setError('')
    setBusy(true)
    try {
      await action()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '교육일정을 처리하지 못했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const deleteItem = async () => {
    if (!item?.canDelete || !await confirmOnce({
      title: '교육일정 삭제',
      message: `'${item.title}' 일정을 삭제하시겠습니까?`,
      confirmLabel: '삭제',
      tone: 'danger',
    })) return
    await perform(() => onDelete(item.id))
  }

  return (
    <>
      <BaseDialog
        open
        usePortal
        panelPreset="default"
        panelClassName="education-dialog education-dialog--schedule"
        ariaLabel={title}
        onClose={close}
        onEscapeRequest={close}
        closeOnBackdrop={!busy}
        closeOnEsc={false}
      >
        <div className="form-dialog__header">
          <div className="form-dialog__heading">
            <h2 className="form-dialog__title">{title}</h2>
          </div>
          <button
            type="button"
            className="form-dialog__close"
            aria-label="닫기"
            disabled={busy}
            onClick={() => { if (!busy) close() }}
          >
            ×
          </button>
        </div>
        <div className="form-dialog__body">
          {editable ? (
            <form id="education-schedule-edit" className="education-form" onSubmit={(event) => {
              event.preventDefault()
              if (!busy && canRegisterRow(row)) void perform(() => onSave(row, item?.id))
            }}>
              <label>교육일자
                <AppDateInput value={row.date} onChange={(value) => setValue('date', value)} required disabled={busy} />
              </label>
              <label>교육기관/제목
                <FormInput value={row.title} onChange={(event) => setValue('title', event.target.value)} required maxLength={160} disabled={busy} />
              </label>
              <label>강사
                <FormInput value={row.instructor} onChange={(event) => setValue('instructor', event.target.value)} maxLength={100} disabled={busy} />
              </label>
              <fieldset className="education-emphasis-field">
                <legend>교육일정 강조</legend>
                {EDUCATION_EMPHASIS_OPTIONS.map((option) => (
                  <label key={option.value} className="education-emphasis-option" data-emphasis={option.value}>
                    <input type="radio" name="education-emphasis" value={option.value}
                      checked={(row.emphasis ?? 'normal') === option.value} disabled={busy}
                      onChange={() => setRow((current) => ({ ...current, emphasis: option.value }))} />
                    <span>{option.label}</span>
                  </label>
                ))}
              </fieldset>
            </form>
          ) : (
            <dl className="education-details">
              {educationScheduleDetailRows(item, scopes).map((field) => (
                <div className="education-details-row" key={field.label}>
                  <dt>{field.label}</dt>
                  <dd>{field.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="form-dialog__footer">
          <DialogActions>
            <Button variant="secondary" onClick={close} disabled={busy}>{editable ? '취소' : '닫기'}</Button>
            {item?.canDelete && <Button variant="danger" onClick={() => void deleteItem()} disabled={busy}>삭제</Button>}
            {editable && (
              <Button type="submit" form="education-schedule-edit" loading={busy} disabled={!canRegisterRow(row)}>
                {item ? '저장' : '등록'}
              </Button>
            )}
          </DialogActions>
        </div>
      </BaseDialog>
      {confirmDialog}
    </>
  )
}
