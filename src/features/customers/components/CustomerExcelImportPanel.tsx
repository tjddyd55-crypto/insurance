import { checkCoverage, inspectWorkbook, selectedWorkbook } from '../utils/customerExcelSourceCheck'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useConfirmDialog } from '../../../components/dialog'
import { HiddenFileInput } from '../../../components/common/HiddenFileInput'
import { FormButton } from '../../../components/form'

import type { CustomerExcelPrepareResult, CustomerUploadBatchResult } from '../utils/customerExcelUpload'
import {
  downloadExcludedRowsExcel,
  downloadFailedApiRowsExcel,
  downloadFailedPayloadsJson,
  downloadCustomerUploadSampleXlsx,
  prepareCustomerExcelImport,
  uploadCustomers,
} from '../utils/customerExcelUpload'
import { CustomerExcelAiConvertPreviewModal } from './CustomerExcelAiConvertPreviewModal'
import { CustomerExcelGptGuideModal } from './CustomerExcelGptGuideModal'
import { ApiError } from '../../../lib/apiClient'
import {
  convertCustomerExcelWithAiPollingApi,
  customerExcelAiConvertBase64ToFile,
  dismissCustomerExcelAiConvertJobApi,
  getCurrentCustomerExcelAiConvertJobApi,
  getCustomerExcelAiConvertJobApi,
  retryFailedCustomerExcelAiConvertJobApi,
  type CustomerExcelAiConvertJobPollResult,
  type CustomerExcelAiConvertResult,
} from '../utils/customerExcelAiConvertApi'
import './customer-excel-gpt-guide.css'
import './customer-excel-ai-convert.css'
import './customer-excel-import-panel.css'

export type CustomerExcelImportPanelProps = {
  token: string
  onUploadsFinished: () => void | Promise<void>
  variant?: 'pc' | 'mobile'
}

export function CustomerExcelImportPanel({
  token,
  onUploadsFinished,
  variant = 'pc',
}: CustomerExcelImportPanelProps) {
  const { confirm, confirmDialog } = useConfirmDialog()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const aiFileInputRef = useRef<HTMLInputElement>(null)
  const gptGuideTriggerRef = useRef<HTMLSpanElement>(null)
  const [gptGuideOpen, setGptGuideOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [parsePhase, setParsePhase] = useState(false)
  const [prepare, setPrepare] = useState<CustomerExcelPrepareResult | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [result, setResult] = useState<CustomerUploadBatchResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aiConvertBusy, setAiConvertBusy] = useState(false)
  const [aiConvertProgress, setAiConvertProgress] = useState<{
    completedBatches: number
    totalBatches: number
  } | null>(null)
  const aiConvertAbortRef = useRef<AbortController | null>(null)
  const [aiConvertResult, setAiConvertResult] = useState<CustomerExcelAiConvertResult | null>(null)
  const [aiPreviewOpen, setAiPreviewOpen] = useState(false)
  const [aiConvertJobId, setAiConvertJobId] = useState<string | null>(null)
  const [aiConvertPartialFailed, setAiConvertPartialFailed] = useState(false)
  const pollStopRef = useRef(false)

  function applyAiJobSnapshot(snap: CustomerExcelAiConvertJobPollResult) {
    setAiConvertJobId(snap.jobId)
    setAiConvertPartialFailed(snap.status === 'partial_failed')
    const total = snap.totalBatches || snap.totalChunks || 0
    const done = snap.completedBatches || snap.completedChunks || 0
    if (total > 0) {
      setAiConvertProgress({ completedBatches: done, totalBatches: total })
    }
    if (snap.result) {
      setAiConvertResult(snap.result)
    }
    if (snap.status === 'running' || snap.status === 'queued') {
      setAiConvertBusy(true)
    }
    if (snap.status === 'completed' || snap.status === 'partial_failed') {
      setAiConvertBusy(false)
      setAiConvertProgress(null)
      if (snap.result) {
        setAiPreviewOpen(true)
      }
    }
    if (snap.status === 'failed') {
      setAiConvertBusy(false)
      setAiConvertProgress(null)
      setError(snap.error?.message ?? 'AI 자동 정리에 실패했습니다.')
    }
  }

  const pollJobUntilSettled = useCallback(
    async (jobId: string, signal?: AbortSignal) => {
      for (;;) {
        if (signal?.aborted || pollStopRef.current) {
          return
        }
        let snap: CustomerExcelAiConvertJobPollResult | null = null
        let lastErr: unknown
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            snap = await getCustomerExcelAiConvertJobApi(token, jobId)
            lastErr = null
            break
          } catch (err) {
            lastErr = err
            if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408) {
              throw err
            }
            await new Promise((resolve) => {
              window.setTimeout(resolve, 400 * (attempt + 1))
            })
          }
        }
        if (!snap) {
          throw lastErr instanceof Error ? lastErr : new Error('AI 변환 작업 상태를 확인하지 못했습니다.')
        }
        applyAiJobSnapshot(snap)
        if (snap.status === 'completed' || snap.status === 'partial_failed' || snap.status === 'failed') {
          return
        }
        await new Promise((resolve) => {
          window.setTimeout(resolve, 2000)
        })
      }
    },
    [token],
  )

  useEffect(() => {
    pollStopRef.current = false
    if (!token) {
      return
    }
    void (async () => {
      try {
        const current = await getCurrentCustomerExcelAiConvertJobApi(token)
        if (!current || pollStopRef.current) {
          return
        }
        applyAiJobSnapshot(current)
        if (current.status === 'running' || current.status === 'queued') {
          const abort = new AbortController()
          aiConvertAbortRef.current = abort
          void pollJobUntilSettled(current.jobId, abort.signal)
        }
      } catch {
        /* ignore resume errors */
      }
    })()
    return () => {
      pollStopRef.current = true
      aiConvertAbortRef.current?.abort()
    }
  }, [token, pollJobUntilSettled])

  type Source = { book: Awaited<ReturnType<typeof inspectWorkbook>>; names: string[]; file: File }
  const [selection, setSelection] = useState<Source | null>(null)
  const sourceRef = useRef<{ source: Source; jobId: string | null } | null>(null)
  const [report, setReport] = useState<{ result: CustomerExcelAiConvertResult; lines: string[] } | null>(null)

  useEffect(() => {
    const current = sourceRef.current
    if (!current || current.jobId !== aiConvertJobId || !aiConvertResult || !aiPreviewOpen || aiConvertBusy) return
    let cancelled = false
    const result = aiConvertResult
    void (async () => {
      try {
        const output = await inspectWorkbook(customerExcelAiConvertBase64ToFile(result.fileName, result.fileBase64))
        if (cancelled || current !== sourceRef.current) return
        setReport({ result, lines: checkCoverage(current.source.book, current.source.names, output) })
      } catch {
        if (!cancelled) setReport({ result, lines: ['원본 대조 실패. 변환 파일을 직접 확인해 주세요.'] })
      }
    })()
    return () => { cancelled = true }
  }, [aiConvertResult, aiConvertJobId, aiPreviewOpen, aiConvertBusy])

  useEffect(() => () => { sourceRef.current = null }, [token])

  function convertPicked(picked: File, source?: Source) {
    sourceRef.current = source ? { source, jobId: null } : null
    resetStatus()
    void (async () => {
      aiConvertAbortRef.current?.abort()
      const abort = new AbortController()
      aiConvertAbortRef.current = abort
      setAiConvertBusy(true)
      setAiConvertProgress(null)
      setError(null)
      setAiConvertResult(null)
      setAiPreviewOpen(false)
      setAiConvertPartialFailed(false)
      setAiConvertJobId(null)
      try {
        const converted = await convertCustomerExcelWithAiPollingApi(token, picked, {
          signal: abort.signal,
          onProgress: (snap) => {
            if (abort.signal.aborted) return
            if (sourceRef.current) sourceRef.current.jobId = snap.jobId
            applyAiJobSnapshot(snap)
          },
        })
        if (abort.signal.aborted) return
        setAiConvertResult(converted)
        setAiPreviewOpen(true)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        setError(err instanceof Error ? err.message : 'AI 자동 정리에 실패했습니다.')
      } finally {
        if (aiConvertAbortRef.current === abort) {
          setAiConvertBusy(false)
          setAiConvertProgress(null)
        }
      }
    })()
  }

  function resetStatus() {
    setSelection(null)
    setResult(null)
    setError(null)
    setProgress(null)
    setPrepare(null)
    setPreviewOpen(false)
  }

  function runPreview(overrideFile?: File | null) {
    void (async () => {
      const targetFile = overrideFile ?? file
      if (!targetFile || !token) {
        return
      }
      setBusy(true)
      setError(null)
      setResult(null)
      setPrepare(null)
      setPreviewOpen(false)
      setParsePhase(true)
      if (overrideFile) {
        setFile(overrideFile)
      }
      try {
        const prep = await prepareCustomerExcelImport(targetFile)
        setPrepare(prep)
        setPreviewOpen(true)
        if (prep.payloads.length === 0) {
          setError(
            `업로드할 유효한 행이 없습니다. (시트 ${prep.stats.totalSheetRows}행 중 주민번호 형식 오류 ${prep.stats.skippedInvalidSsnCount}건, 기타 제외 ${prep.stats.skippedOtherCount}건)`,
          )
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '처리에 실패했습니다.')
      } finally {
        setParsePhase(false)
        setBusy(false)
      }
    })()
  }

  function runUploadConfirmed() {
    if (!prepare || prepare.payloads.length === 0 || !token) {
      return
    }
    void (async () => {
      setBusy(true)
      setError(null)
      setResult(null)
      setPreviewOpen(false)
      setProgress(null)
      try {
        const batch = await uploadCustomers(
          token,
          prepare.payloads,
          (done, total) => {
            setProgress({ done, total })
          },
          {
            importBundles: prepare.importBundles,
            relatedSheets: prepare.relatedSheets,
          },
        )
        setResult(batch)
        if (batch.success > 0) {
          await onUploadsFinished()
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '업로드에 실패했습니다.')
      } finally {
        setBusy(false)
      }
    })()
  }

  const prepStats = prepare?.stats
  const showExcludedDownload = prepare && (prepare.excludedRows.length > 0 || Boolean(prepare.heldEntries?.length))
  const confirmMessage =
    prepare && prepare.payloads.length > 0
      ? `총 ${prepare.payloads.length}건을 서버에 등록합니다. 제외 ${prepare.excludedRows.length}행, 보류 차량 ${prepare.heldCars ?? 0}행은 등록되지 않습니다. 계속할까요?`
      : ''


  return (
    <div
      className={`customers-excel-import-panel customers-excel-import-panel--${variant}`}
      aria-label="고객 엑셀 업로드"
    >
      <div className="customers-excel-import-panel__toolbar">
        <FormButton
          htmlType="button"
          variant="secondary"
          className="link-btn link-btn--compact"
          onClick={() => {
            downloadCustomerUploadSampleXlsx()
          }}
        >
          샘플 다운로드
        </FormButton>
        <span ref={gptGuideTriggerRef}>
          <FormButton
            htmlType="button"
            variant="secondary"
            className="link-btn link-btn--compact"
            aria-haspopup="dialog"
            aria-expanded={gptGuideOpen}
            onClick={() => setGptGuideOpen(true)}
          >
            GPT 활용법
          </FormButton>
        </span>
      </div>

      <div className="customers-excel-import-panel__copy">
        <p className="customers-excel-import-panel__hint">
          기존 고객 엑셀을 샘플 양식에 맞게 변환해야 한다면 GPT 활용법을 확인해 주세요.
        </p>
        <p className="customers-excel-import-panel__hint">
          AI 자동 정리 업로드는 xlsx·xls·csv 파일이며, 한 파일당 최대 20MB까지 지원합니다.
        </p>
        <p className="customers-excel-import-panel__intro">
          이름은 필수이며, 연락처와 주민번호 중 하나만 있어도 업로드할 수 있습니다. 성별이 비어 있어도 주민번호가
          있으면 자동으로 입력됩니다.
        </p>
      </div>

      <div className="customers-excel-import-panel__row">
        {/* 미리보기 버튼 옆의 「파일 선택」이 트리거다. 드롭존은 이 한 줄을 밀어 낸다. */}
        <HiddenFileInput
          ref={fileInputRef}
          className="customers-excel-import-panel__file-input"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null
            setFile(f)
            resetStatus()
          }}
        />
        <FormButton
          htmlType="button"
          variant="action"
          className="link-btn link-btn--compact"
          onClick={() => fileInputRef.current?.click()}
        >
          파일 선택
        </FormButton>
        {file ? <span className="customers-excel-import-panel__fname">{file.name}</span> : null}
        <FormButton
          htmlType="button"
          variant="action"
          className="filter-button customers-excel-import-panel__upload-btn"
          disabled={!file || busy || aiConvertBusy}
          onClick={() => runPreview()}
        >
          미리보기
        </FormButton>
        <HiddenFileInput
          ref={aiFileInputRef}
          className="customers-excel-import-panel__file-input"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null
            e.target.value = ''
            if (!picked || !token) {
              return
            }
            resetStatus()
            setSelection(null)
            setReport(null)
            if (/\.csv$/i.test(picked.name)) {
              convertPicked(picked)
              return
            }
            setBusy(true)
            void inspectWorkbook(picked).then((book) => {
              const names = book.SheetNames
              const basic = names.find((name) => ['고객기본정보', '고객데이터'].includes(name))
              const selected = basic
                ? names.filter((name) => [basic, '자동차', '추가정보', '화재보험', '알림일', '입력안내'].includes(name))
                : [names.includes('고객정보') ? '고객정보' : names[0]]
              const source = { book, names: selected, file: picked }
              if (names.length === 1) convertPicked(picked, source)
              else setSelection(source)
            }).catch(() => setError('엑셀 시트를 읽지 못했습니다.')).finally(() => setBusy(false))
          }}
        />
        <FormButton
          htmlType="button"
          variant="action"
          className="cta-button customers-excel-import-panel__ai-btn"
          disabled={busy || aiConvertBusy}
          onClick={() => aiFileInputRef.current?.click()}
        >
          AI 자동 정리 업로드
        </FormButton>
      </div>

      {selection ? (
        <fieldset>
          <legend>AI 변환할 시트 선택</legend>
          <p>선택한 시트만 전송합니다. 자동차 등 연결할 시트도 함께 선택하세요.</p>
          {selection.book.SheetNames.map((name) => (
            <FormButton key={name} htmlType="button" variant="action" className="filter-button"
              onClick={() => setSelection({ ...selection, names: selection.names.includes(name)
                ? selection.names.filter((item) => item !== name) : [...selection.names, name] })}>
              {selection.names.includes(name) ? '☑ ' : '☐ '}{name}
            </FormButton>
          ))}
          <FormButton htmlType="button" variant="action" className="cta-button"
            disabled={!selection.names.length || busy || aiConvertBusy}
            onClick={() => {
              try {
                convertPicked(selectedWorkbook(selection.book, selection.names, selection.file.name), selection)
              } catch {
                setError('선택한 시트를 준비하지 못했습니다.')
              }
            }}>선택한 시트 변환</FormButton>
          <FormButton htmlType="button" variant="action" className="filter-button" onClick={() => setSelection(null)}>취소</FormButton>
        </fieldset>
      ) : null}
      {aiConvertBusy ? (
        <div className="customers-excel-import-panel__ai-status" aria-busy="true">
          <p>
            {aiConvertProgress && aiConvertProgress.totalBatches > 0
              ? `AI 변환 중... (${aiConvertProgress.completedBatches}/${aiConvertProgress.totalBatches} 구간 처리 중)`
              : 'AI 변환 중...'}
          </p>
          <p className="customers-excel-import-panel__hint">
            다른 메뉴로 이동해도 변환은 계속됩니다. 내정보에서 진행 상황을 다시 확인할 수 있습니다.
          </p>
        </div>
      ) : null}

      {busy && parsePhase ? (
        <p className="customers-excel-import-panel__status" aria-busy="true">
          로딩 중… 파일 분석 중
        </p>
      ) : null}
      {busy && !parsePhase && progress && progress.total > 0 ? (
        <div className="customers-excel-import-panel__progress" aria-busy="true">
          <p className="customers-excel-import-panel__status">
            총 {progress.total.toLocaleString('ko-KR')}건 중 {progress.done.toLocaleString('ko-KR')}건 처리 중… (
            {Math.round((progress.done / progress.total) * 100)}%)
          </p>
          <div
            className="customers-excel-import-panel__progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((progress.done / progress.total) * 100)}
          >
            <div
              className="customers-excel-import-panel__progress-fill"
              style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
            />
          </div>
        </div>
      ) : null}

      {previewOpen && prepare ? (
        <div className="customers-excel-import-panel__preview card" role="region" aria-label="업로드 미리보기">
          <p className="customers-excel-import-panel__preview-title">업로드 전 확인</p>
          <ul className="customers-excel-import-panel__preview-list">
            <li>시트 데이터 총 {prepare.stats.totalSheetRows}행</li>
            <li>업로드 예정 {prepare.stats.uploadReadyCount}건</li>
            {(prepare.stats.relatedCarRows > 0 ||
              prepare.stats.relatedSpecialDateRows > 0 ||
              prepare.stats.relatedCustomFieldRows > 0 ||
              prepare.stats.relatedFireRows > 0) && (
              <li>
                연관 시트: 자동차 {prepare.stats.relatedCarRows}행 · 알림일{' '}
                {prepare.stats.relatedSpecialDateRows}행 · 추가정보 {prepare.stats.relatedCustomFieldRows}행 · 화재보험{' '}
                {prepare.stats.relatedFireRows}행
              </li>
            )}
            {prepare.stats.mergedAbsorbedRowCount > 0 ? (
              <li>
                중복 병합: {prepare.stats.mergedAbsorbedRowCount}건 (고객번호 또는 동일 주민번호와 기본정보 기준
                {prepare.stats.duplicateMergeGroupCount > 0
                  ? ` · 중복 그룹 ${prepare.stats.duplicateMergeGroupCount}개`
                  : ''}
                )
              </li>
            ) : null}
            {prepare.stats.skippedInvalidSsnCount > 0 ? (
              <li className="customers-excel-import-panel__warn">
                주민번호 형식 오류로 제외: {prepare.stats.skippedInvalidSsnCount}건
              </li>
            ) : null}
            {prepare.stats.skippedOtherCount > 0 ? (
              <li>기타 제외(확인 필요 포함): {prepare.stats.skippedOtherCount}건</li>
            ) : null}
          </ul>
          {(prepare.reviewCount || prepare.heldCars) ? (
            <p role="alert">확인 필요 고객 {prepare.reviewCount}행 · 차량 소유자 충돌 {prepare.plateConflicts}건 · 보류 차량 {prepare.heldCars}행. 제외 사유를 확인하고 원본을 수정해 주세요.</p>
          ) : null}
          {prepare.excludedRows.length > 0 ? (
            <details>
              <summary>제외 행 및 사유 {prepare.excludedRows.length}건</summary>
              {prepare.excludedRows.map((row, i) => <div key={i}>{row.excelRow || '병합 후'}행 · {row.reason}</div>)}
            </details>
          ) : null}
          {prepare.heldEntries?.length ? (
            <details>
              <summary>보류 자료 {prepare.heldEntries.length}행 · 제외 엑셀에 포함</summary>
              {prepare.heldEntries.map((entry, index) => (
                <div key={index}>
                  {entry.sheet} {entry.row}행 · {entry.values.importKey || '고객번호 없음'} · {entry.owner}
                  {' · '}{[entry.values.carNumber, entry.values.carModel, entry.values.insuranceCompany,
                    entry.values.title, entry.values.label, entry.values.address].filter(Boolean).join(' / ')}
                  {' · '}{entry.reason}
                </div>
              ))}
            </details>
          ) : null}
          {prepare.relatedSheets.cars.length > 0 ? (
            <details>
              <summary>차량별 보험회사 확인 ({prepare.relatedSheets.cars.length}대)</summary>
              <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                {prepare.relatedSheets.cars.map((car, index) => (
                  <div key={index}>
                    {car.importKey} · {car.carNumber || car.carModel || '번호 미입력'} · {car.insuranceCompany || '보험회사 미입력'}
                  </div>
                ))}
              </div>
            </details>
          ) : null}
          {showExcludedDownload ? (
            <FormButton
              htmlType="button"
              variant="action"
              className="link-btn link-btn--compact customers-excel-import-panel__download"
              onClick={() => downloadExcludedRowsExcel(prepare.excludedRows, undefined, prepare.heldEntries)}
            >
              제외 데이터 다운로드 (엑셀)
            </FormButton>
          ) : null}
          <div className="customers-excel-import-panel__preview-actions">
            <FormButton
              htmlType="button"
              variant="action"
              className="filter-button"
              disabled={busy}
              onClick={() => {
                setPreviewOpen(false)
              }}
            >
              취소
            </FormButton>
            <FormButton
              htmlType="button"
              variant="action"
              className="cta-button"
              disabled={busy || !prepare.payloads.length}
              onClick={() => {
                void (async () => {
                  const confirmed = await confirm({
                    title: '엑셀 업로드',
                    message: confirmMessage,
                    confirmLabel: '업로드',
                  })
                  if (!confirmed) {
                    return
                  }
                  runUploadConfirmed()
                })()
              }}
            >
              {prepare.payloads.length}건 업로드 진행
            </FormButton>
          </div>
        </div>
      ) : null}

      {!busy && result && result.total > 0 ? (
        <p className="customers-excel-import-panel__status customers-excel-import-panel__status--done">
          총 {result.total.toLocaleString('ko-KR')}건 업로드 완료
        </p>
      ) : null}

      {prepStats && !previewOpen && (showExcludedDownload || prepStats.mergedAbsorbedRowCount > 0) ? (
        <p className="customers-excel-import-panel__meta" role="status">
          직전 분석: 시트 {prepStats.totalSheetRows}행 · 병합 {prepStats.mergedAbsorbedRowCount}건 · 주민번호 형식 제외{' '}
          {prepStats.skippedInvalidSsnCount}건
          {showExcludedDownload ? (
            <>
              {' · '}
              <FormButton
                htmlType="button"
                variant="action"
                className="link-btn link-btn--compact"
                onClick={() => prepare && downloadExcludedRowsExcel(prepare.excludedRows, undefined, prepare.heldEntries)}
              >
                제외 데이터 다운로드
              </FormButton>
            </>
          ) : null}
        </p>
      ) : null}

      {result ? (
        <div className="customers-excel-import-panel__result" role="status">
          <p className="customers-excel-import-panel__summary">
            총 {result.total}건 · 성공 {result.success}건 · 실패 {result.failed}건
          </p>
          {result.failed > 0 && result.failedPayloads.length > 0 ? (
            <div className="customers-excel-import-panel__fail-downloads">
              <FormButton
                htmlType="button"
                variant="action"
                className="link-btn link-btn--compact"
                onClick={() =>
                  downloadFailedApiRowsExcel(result.failedPayloads, result.failures)
                }
              >
                실패 데이터 다운로드 (엑셀)
              </FormButton>
              <FormButton
                htmlType="button"
                variant="action"
                className="link-btn link-btn--compact"
                onClick={() => downloadFailedPayloadsJson(result.failedPayloads)}
              >
                실패 데이터 다운로드 (JSON)
              </FormButton>
            </div>
          ) : null}
          {result.failures.length > 0 ? (
            <ul className="customers-excel-import-panel__failures">
              {result.failures.slice(0, 30).map((f, idx) => (
                <li key={`${f.ssn}-${f.phone}-${idx}`}>
                  {f.name} ({f.ssn || f.phone || '—'}): {f.message}
                </li>
              ))}
              {result.failures.length > 30 ? (
                <li className="customers-excel-import-panel__failures-more">… 외 {result.failures.length - 30}건</li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="customers-excel-import-panel__error" role="alert">
          {error}
        </p>
      ) : null}
      {error && !previewOpen && prepare && prepare.excludedRows.length > 0 ? (
        <FormButton
          htmlType="button"
          variant="action"
          className="link-btn link-btn--compact customers-excel-import-panel__download"
          onClick={() => downloadExcludedRowsExcel(prepare.excludedRows, undefined, prepare.heldEntries)}
        >
          제외 데이터 다운로드 (형식 오류·필수값 누락 등)
        </FormButton>
      ) : null}
      {confirmDialog}
      <CustomerExcelGptGuideModal
        open={gptGuideOpen}
        onClose={() => setGptGuideOpen(false)}
        triggerRef={gptGuideTriggerRef}
      />
      <CustomerExcelAiConvertPreviewModal
        open={aiPreviewOpen}
        variant={variant}
        result={aiConvertResult}
        coverage={report && report.result === aiConvertResult && !aiConvertBusy ? report.lines : []}
        busy={busy || aiConvertBusy}
        usePortal
        partialFailed={aiConvertPartialFailed}
        onRetryFailed={
          aiConvertJobId
            ? () => {
                void (async () => {
                  if (!token || !aiConvertJobId) {
                    return
                  }
                  setReport(null)
                  setAiConvertBusy(true)
                  setError(null)
                  try {
                    await retryFailedCustomerExcelAiConvertJobApi(token, aiConvertJobId)
                    const abort = new AbortController()
                    aiConvertAbortRef.current = abort
                    await pollJobUntilSettled(aiConvertJobId, abort.signal)
                  } catch (e) {
                    setError(e instanceof Error ? e.message : '재시도에 실패했습니다.')
                    setAiConvertBusy(false)
                  }
                })()
              }
            : undefined
        }
        onClose={() => {
          sourceRef.current = null
          setReport(null)
          setAiPreviewOpen(false)
          if (token && aiConvertJobId) {
            void dismissCustomerExcelAiConvertJobApi(token, aiConvertJobId).catch(() => undefined)
          }
        }}
        onConfirmUpload={() => {
          if (!aiConvertResult) {
            return
          }
          const convertedFile = customerExcelAiConvertBase64ToFile(
            aiConvertResult.fileName,
            aiConvertResult.fileBase64,
          )
          setAiPreviewOpen(false)
          sourceRef.current = null
          setReport(null)
          runPreview(convertedFile)
        }}
      />
    </div>
  )
}
