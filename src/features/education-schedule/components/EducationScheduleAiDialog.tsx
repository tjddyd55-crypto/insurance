import { useRef, useState } from 'react'
import AppDateInput from '../../../components/common/AppDateInput'
import FileUploader from '../../../components/common/FileUploader'
import { DialogActions, FormDialog } from '../../../components/dialog'
import FormInput from '../../../components/form/FormInput'
import { Button } from '../../../components/ui/Button'
import {
  analyzeEducationImage,
  bulkRegisterEducationSchedules,
  confirmEducationImageMonth,
  type AnalysisResult,
  type BulkResult,
} from '../api/educationScheduleApi'
import {
  buildReviewRows,
  canRegisterRow,
  isReviewDuplicate,
  selectedReviewInputs,
  toggleAllReviewRows,
  type ReviewRow,
} from '../domain/educationReview'
import { useEducationDialogClose } from './useEducationDialogClose'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_ROWS = 500

type Props = {
  token: string
  scope: string
  anchorMonth: string
  variant: 'pc' | 'mobile'
  onClose: () => void
  onRegistered: (dates: string[]) => void
  onManual: () => void
}

function ReviewRows({ variant, rows, disabled, onChange }: {
  variant: Props['variant']
  rows: ReviewRow[]
  disabled: boolean
  onChange: (rows: ReviewRow[]) => void
}) {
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
    return {
      select: <FormInput type="checkbox" aria-label={fieldLabel('선택')} checked={row.selected} disabled={disabled} onChange={(event) => update({ selected: event.target.checked })} />,
      date: disabled && !row.date
        ? <span>{row.day ? `${row.day}일` : '날짜 확인 필요'}</span>
        : <AppDateInput aria-label={fieldLabel('날짜')} value={row.date} disabled={disabled} onChange={(date) => update({ date })} />,
      title: <FormInput aria-label={fieldLabel('교육기관/제목')} value={row.title} maxLength={160} disabled={disabled} onChange={(event) => update({ title: event.target.value })} />,
      instructor: <FormInput aria-label={fieldLabel('강사')} value={row.instructor} maxLength={100} disabled={disabled} onChange={(event) => update({ instructor: event.target.value })} />,
      exclude: <Button size="sm" variant="secondary" aria-label={fieldLabel('제외')} disabled={disabled} onClick={() => onChange(rows.filter((item) => item.id !== row.id))}>제외</Button>,
      info: (
        <>
          {isReviewDuplicate(row) && <p>중복 후보</p>}
          {row.reviewReasons.length > 0 && <p>검토 필요 · {row.reviewReasons.join(' ')}</p>}
        </>
      ),
    }
  }

  if (variant === 'mobile') {
    return (
      <>
        <label className="education-select-all">{selectAll} 전체 선택</label>
        <ul className="education-review-list">
          {rows.map((row, index) => {
            const field = fields(row, index)
            return (
              <li key={row.id}>
                <div className="education-review-list-actions"><label>{field.select} 선택</label>{field.exclude}</div>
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
    <table className="education-review-table">
      <thead>
        <tr>
          <th scope="col"><label>{selectAll} 전체 선택</label></th>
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
            <tr key={row.id}>
              <td>{field.select}</td><td>{field.date}</td><td>{field.title}</td>
              <td>{field.instructor}</td><td>{field.info}{field.exclude}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default function EducationScheduleAiDialog({ token, scope, anchorMonth, variant, onClose, onRegistered, onManual }: Props) {
  const [file, setFile] = useState<File>()
  const [analysis, setAnalysis] = useState<AnalysisResult>()
  const [yearMonth, setYearMonth] = useState('')
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [result, setResult] = useState<BulkResult>()
  const [busy, setBusy] = useState<'analyze' | 'confirm' | 'save'>()
  const [error, setError] = useState('')
  const nextManualId = useRef(-1)
  const { close, confirmDialog } = useEducationDialogClose(onClose, Boolean(busy), Boolean(!result && (file || analysis)))

  const perform = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setError('')
    setBusy(kind)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : '요청을 처리하지 못했습니다.')
    } finally {
      setBusy(undefined)
    }
  }
  const setReview = (value: AnalysisResult) => {
    if (!Array.isArray(value.rows) || !Array.isArray(value.excluded)) {
      throw new Error('분석 결과를 불러오지 못했습니다.')
    }
    setRows(buildReviewRows(value.rows))
    setAnalysis(value)
    setYearMonth(value.yearMonth ?? '')
  }
  const analyze = () => {
    if (!file || busy) return
    void perform('analyze', async () => {
      setReview(await analyzeEducationImage(token, scope, file))
      setFile(undefined)
    })
  }
  const confirmMonth = () => {
    if (!analysis?.draft || !yearMonth || busy) return
    const draft = analysis.draft
    void perform('confirm', async () => setReview(await confirmEducationImageMonth(token, scope, yearMonth, draft)))
  }
  const addRow = () => {
    const row: ReviewRow = {
      id: nextManualId.current--, date: `${analysis?.yearMonth ?? anchorMonth}-01`,
      day: null, title: '', instructor: '', selected: true, reviewReasons: [],
    }
    setRows((current) => [...current, row])
  }
  const selection = selectedReviewInputs(rows)
  const register = () => {
    if (!selection.length || selection.some((row) => !canRegisterRow(row))) {
      setError('선택한 행의 날짜와 교육기관/제목을 확인해 주세요.')
      return
    }
    void perform('save', async () => {
      const response = await bulkRegisterEducationSchedules(token, scope, selection)
      if (!Array.isArray(response.results) || response.results.length !== selection.length) {
        throw new Error('일괄등록 결과를 확인하지 못했습니다. 다시 시도해 주세요.')
      }
      setResult(response)
      onRegistered(selection.map((row) => row.date))
    })
  }

  return (
    <>
      <FormDialog
        open
        usePortal
        panelPreset="largeForm"
        panelClassName="education-dialog"
        title="AI 이미지 등록"
        onClose={close}
        onEscapeRequest={close}
        disableClose={Boolean(busy)}
        footer={
          <DialogActions>
            <Button variant="secondary" onClick={close} disabled={Boolean(busy)}>{result ? '닫기' : '취소'}</Button>
            {!analysis && <Button onClick={analyze} loading={busy === 'analyze'} disabled={!file}>분석</Button>}
            {analysis && !analysis.needsYearMonthConfirm && !result && (
              <Button onClick={register} loading={busy === 'save'} disabled={!selection.length}>
                선택 일괄등록 ({selection.length}건)
              </Button>
            )}
          </DialogActions>
        }
      >
        <div className="education-ai">
          {!analysis && (
            <FileUploader
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              multiple={false}
              selectedNames={file ? [file.name] : []}
              hintLines={['JPG, JPEG, PNG, WEBP · 최대 20 MB']}
              statusText={busy === 'analyze' ? '달력 이미지를 분석 중입니다…' : undefined}
              disabled={Boolean(busy)}
              validateFile={(item) => {
                if (!/\.(jpe?g|png|webp)$/i.test(item.name)) return 'JPG, JPEG, PNG, WEBP 이미지를 선택해 주세요.'
                if (!item.size || item.size > MAX_IMAGE_BYTES) return '파일 크기는 1바이트~20 MB여야 합니다.'
                return null
              }}
              onFiles={(files) => {
                if (files.length !== 1) {
                  setError('달력 이미지 한 장을 선택해 주세요.')
                  return
                }
                setFile(files[0])
                setError('')
              }}
              onInvalidBatch={(failures) => setError(failures[0].message)}
            />
          )}
          {analysis?.needsYearMonthConfirm && (
            <>
              <p>이미지의 연월을 확인해 주세요. 인식된 값 · {analysis.year ? `${analysis.year}년` : '연도 미확인'} / {analysis.month ? `${analysis.month}월` : '월 미확인'}</p>
              <div className="education-ai-month">
                <FormInput type="month" placeholder="YYYY-MM" aria-label="이미지 교육일정 연월" value={yearMonth} onChange={(event) => setYearMonth(event.target.value)} disabled={Boolean(busy)} />
                <Button variant="secondary" onClick={confirmMonth} loading={busy === 'confirm'} disabled={!yearMonth}>연월 확인</Button>
              </div>
            </>
          )}
          {analysis?.excluded.length ? (
            <section aria-label="제외한 공휴일">
              <p>공휴일로 제외된 항목</p>
              <ul>{analysis.excluded.map((item, index) => <li key={index}>{item.date} {item.text}</li>)}</ul>
            </section>
          ) : null}
          {analysis && !result && (
            <>
              {!rows.length && <p>분석된 교육일정이 없습니다.</p>}
              {rows.length > 0 && (
                <ReviewRows variant={variant} rows={rows} disabled={Boolean(busy) || analysis.needsYearMonthConfirm} onChange={setRows} />
              )}
              {!analysis.needsYearMonthConfirm && <Button variant="secondary" onClick={addRow} disabled={Boolean(busy) || rows.length >= MAX_ROWS}>행 직접 추가</Button>}
            </>
          )}
          {result && <p role="status">등록 {result.created}건 / 중복 {result.duplicate}건</p>}
          {error && <p role="alert">{error}</p>}
          {error && !analysis && <Button variant="secondary" onClick={onManual}>직접 일정 등록</Button>}
        </div>
      </FormDialog>
      {confirmDialog}
    </>
  )
}
