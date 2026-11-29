import { useEffect, useRef, useState } from 'react'
import FileUploader from '../../../components/common/FileUploader'
import { BaseDialog, DialogActions } from '../../../components/dialog'
import { LoadingState } from '../../../components/feedback/LoadingState'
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
  buildEducationAiQaAnalysis,
  readEducationAiQaMode,
} from '../domain/educationAiQaStub'
import {
  buildReviewRows,
  canRegisterRow,
  selectedReviewInputs,
  type ReviewRow,
} from '../domain/educationReview'
import EducationScheduleExcludedNotice from './EducationScheduleExcludedNotice'
import EducationScheduleReviewRows from './EducationScheduleReviewRows'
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

function currentQaMode() {
  if (typeof window === 'undefined') return null
  return readEducationAiQaMode(window.location.search, window.location.hostname)
}

export default function EducationScheduleAiDialog({ token, scope, anchorMonth, variant, onClose, onRegistered, onManual }: Props) {
  const [file, setFile] = useState<File>()
  const [previewUrl, setPreviewUrl] = useState('')
  const [analysis, setAnalysis] = useState<AnalysisResult>()
  const [yearMonth, setYearMonth] = useState('')
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [result, setResult] = useState<BulkResult>()
  const [busy, setBusy] = useState<'analyze' | 'confirm' | 'save'>()
  const [error, setError] = useState('')
  const [qaFailUsed, setQaFailUsed] = useState(false)
  const nextManualId = useRef(-1)
  const changeInputRef = useRef<HTMLInputElement>(null)
  const { close, confirmDialog } = useEducationDialogClose(onClose, Boolean(busy), Boolean(!result && (file || analysis)))
  const qaMode = currentQaMode()
  const canAnalyze = Boolean(file) || Boolean(qaMode)

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    if (!file) {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const perform = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    if (busy) return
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
  const validateImage = (item: File) => {
    if (!/\.(jpe?g|png|webp)$/i.test(item.name)) return 'JPG, JPEG, PNG, WEBP 이미지를 선택해 주세요.'
    if (!item.size || item.size > MAX_IMAGE_BYTES) return '파일 크기는 1바이트~20 MB여야 합니다.'
    return null
  }
  const pickFile = (item: File) => {
    const message = validateImage(item)
    if (message) {
      setError(message)
      return
    }
    setFile(item)
    setError('')
  }
  const resolveQaAnalysis = (): AnalysisResult | 'fail' | null => {
    if (!qaMode) return null
    if (qaMode === 'fail' && !qaFailUsed) return 'fail'
    const countMode = qaMode === 'fail' ? '5' : qaMode
    if (!/^\d+$/.test(countMode)) return null
    return buildEducationAiQaAnalysis(countMode, anchorMonth)
  }
  const analyze = () => {
    if ((!file && !qaMode) || busy) return
    void perform('analyze', async () => {
      const qa = resolveQaAnalysis()
      if (qa === 'fail') {
        setQaFailUsed(true)
        throw new Error('이미지 분석에 실패했습니다. 다시 시도해 주세요.')
      }
      setReview(qa ?? await analyzeEducationImage(token, scope, file as File))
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

  const description = analysis && !result ? (
    <>
      <p>분석 결과를 확인한 뒤 등록할 일정을 선택해 주세요.</p>
      <p>추출 {rows.length}건 · 선택 {selection.length}건</p>
    </>
  ) : result ? (
    <p>등록 결과를 확인해 주세요.</p>
  ) : (
    <p>달력 이미지를 올리면 교육일정을 추출합니다.</p>
  )

  return (
    <>
      <BaseDialog
        open
        usePortal
        panelPreset="largeForm"
        panelClassName="education-dialog education-dialog--ai"
        ariaLabel="AI 이미지 등록"
        onClose={close}
        onEscapeRequest={close}
        closeOnBackdrop={false}
        closeOnEsc={false}
      >
        <div className="form-dialog__header">
          <div className="form-dialog__heading">
            <h2 className="form-dialog__title">AI 이미지 등록</h2>
            <div className="form-dialog__description">{description}</div>
          </div>
          <button
            type="button"
            className="form-dialog__close"
            aria-label="닫기"
            disabled={Boolean(busy)}
            onClick={() => { if (!busy) close() }}
          >
            ×
          </button>
        </div>
        <div className="form-dialog__body">
        <div className="education-ai">
          {!analysis && busy !== 'analyze' && !file && (
            <FileUploader
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              multiple={false}
              selectedNames={[]}
              primaryHint="달력 이미지를 드래그하거나 클릭하여 선택하세요."
              hintLines={['JPG, JPEG, PNG, WEBP · 최대 20 MB']}
              disabled={Boolean(busy)}
              validateFile={validateImage}
              onFiles={(files) => {
                if (files.length !== 1) {
                  setError('달력 이미지 한 장을 선택해 주세요.')
                  return
                }
                pickFile(files[0])
              }}
              onInvalidBatch={(failures) => setError(failures[0].message)}
            />
          )}
          {!analysis && busy !== 'analyze' && file && (
            <div className="education-ai-preview">
              {previewUrl ? <img src={previewUrl} alt="선택한 달력 이미지 미리보기" /> : null}
              <p className="education-ai-filename">{file.name}</p>
              <div className="education-ai-preview-actions">
                <input
                  ref={changeInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  hidden
                  onChange={(event) => {
                    const next = event.target.files?.[0]
                    if (next) pickFile(next)
                    event.target.value = ''
                  }}
                />
                <Button type="button" variant="secondary" size="sm" onClick={() => changeInputRef.current?.click()}>변경</Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => { setFile(undefined); setError('') }}>제거</Button>
              </div>
            </div>
          )}
          {busy === 'analyze' && (
            <LoadingState message="교육일정 이미지를 분석하고 있습니다." className="education-ai-loading" />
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
          {analysis && !result ? (
            <EducationScheduleExcludedNotice extractedCount={rows.length} excluded={analysis.excluded} />
          ) : null}
          {analysis && !result && (
            <>
              {!rows.length && <p>분석된 교육일정이 없습니다.</p>}
              {rows.length > 0 && (
                <EducationScheduleReviewRows variant={variant} rows={rows} disabled={Boolean(busy) || analysis.needsYearMonthConfirm} onChange={setRows} />
              )}
              {!analysis.needsYearMonthConfirm && <Button variant="secondary" onClick={addRow} disabled={Boolean(busy) || rows.length >= MAX_ROWS}>행 직접 추가</Button>}
            </>
          )}
          {result && <p role="status">등록 {result.created}건 / 중복 {result.duplicate}건</p>}
          {error && <p role="alert">{error}</p>}
          {error && !analysis && busy !== 'analyze' && (
            <div className="education-ai-preview-actions">
              <Button variant="secondary" onClick={analyze} disabled={!canAnalyze}>다시 분석</Button>
              <Button variant="secondary" onClick={onManual}>직접 일정 등록</Button>
            </div>
          )}
        </div>
        </div>
        <div className="form-dialog__footer">
          <div className="education-ai-footer">
            {analysis && !analysis.needsYearMonthConfirm && !result ? (
              <p className="education-ai-footer-count">선택된 일정 {selection.length}건</p>
            ) : <span />}
            <DialogActions>
              <Button variant="secondary" onClick={close} disabled={Boolean(busy)}>{result ? '닫기' : '취소'}</Button>
              {!analysis && (
                <Button onClick={analyze} loading={busy === 'analyze'} disabled={!canAnalyze || Boolean(busy)}>분석</Button>
              )}
              {analysis && !analysis.needsYearMonthConfirm && !result && (
                <Button onClick={register} loading={busy === 'save'} disabled={!selection.length || Boolean(busy)}>
                  {selection.length}건 등록하기
                </Button>
              )}
            </DialogActions>
          </div>
        </div>
      </BaseDialog>
      {confirmDialog}
    </>
  )
}
