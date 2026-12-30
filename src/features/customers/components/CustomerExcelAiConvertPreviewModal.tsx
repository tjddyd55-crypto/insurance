import { BaseDialog } from '../../../components/dialog/BaseDialog'
import { FormButton } from '../../../components/form'
import { CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO, CUSTOMER_EXCEL_SAMPLE_HEADERS } from '../config/customerExcelUploadColumnSsot'
import type { CustomerExcelAiConvertResult } from '../utils/customerExcelAiConvertApi'
import { downloadCustomerExcelAiConvertFile } from '../utils/customerExcelAiConvertApi'
import './customer-excel-ai-convert.css'

export type CustomerExcelAiConvertPreviewModalProps = {
  coverage?: string[]
  open: boolean
  variant: 'pc' | 'mobile'
  result: CustomerExcelAiConvertResult | null
  onClose: () => void
  onConfirmUpload: () => void
  busy?: boolean
  usePortal?: boolean
  partialFailed?: boolean
  onRetryFailed?: () => void
}

const PREVIEW_KEYS = ['importKey', 'name', 'phone', 'ssn', 'birthDate', 'gender', 'memo'] as const

export function CustomerExcelAiConvertPreviewModal({
  open,
  variant,
  result,
  onClose,
  onConfirmUpload,
  busy = false,
  usePortal = true,
  partialFailed = false,
  onRetryFailed,
  coverage = [],
}: CustomerExcelAiConvertPreviewModalProps) {
  const summary = result?.summary
  const previewRows = result?.previewRows ?? []

  const labelByKey = new Map(
    CUSTOMER_EXCEL_SAMPLE_HEADERS.map((key, i) => [key, CUSTOMER_EXCEL_SAMPLE_HEADER_LABELS_KO[i] ?? key]),
  )

  return (
    <BaseDialog
      open={open}
      onClose={onClose}
      ariaLabel="AI 변환 결과 미리보기"
      closeOnBackdrop={false}
      closeOnEsc={false}
      onEscapeRequest={onClose}
      usePortal={usePortal}
      panelPreset="cardPayment"
      panelClassName={`customer-excel-ai-convert-modal customer-excel-ai-convert-modal--${variant}`}
    >
      <header className="customer-excel-ai-convert-modal__header">
        <h2 className="customer-excel-ai-convert-modal__title">AI 변환 결과 확인</h2>
      </header>
      <div className="customer-excel-ai-convert-modal__body">
          {summary ? (
            <div className="customer-excel-ai-convert-modal__stats">
              <p>
                <strong>변환 결과 {summary.convertedRows.toLocaleString('ko-KR')}행</strong>
                {' · '}중복 및 필수값 확인 전
              </p>
              {summary.mode === 'tabular' ? (
                <p>원본 {summary.totalSourceRows}행 · 건너뜀 {summary.skippedRows}행</p>
              ) : (
                <p>한 셀에 여러 명이 포함될 수 있습니다. 다음 단계에서 등록 가능 인원을 확인하세요.</p>
              )}
              {coverage.length ? (
                <details open>
                  <summary>선택 시트와 결과 열 대조</summary>
                  {coverage.map((line) => <div key={line}>{line}</div>)}
                  <small>번호 형식 기준으로 비교한 결과입니다. 실제 소유자와 누락 여부는 원본에서 확인해 주세요.</small>
                </details>
              ) : <p>원본 번호 대조 미확인</p>}
              <ul>
                <li>
                  처리 시트: {summary.sheetName} ({summary.mode === 'tabular' ? '표 형식' : '비구조'})
                </li>
                {summary.mappedColumns.length > 0 ? (
                  <li>
                    매핑된 열:{' '}
                    {summary.mappedColumns
                      .slice(0, 12)
                      .map((c) => `${c.source}→${c.targetLabel}`)
                      .join(', ')}
                    {summary.mappedColumns.length > 12 ? ' …' : ''}
                  </li>
                ) : null}
                {summary.unmappedColumns.length > 0 ? (
                  <li>메모로 보존된 열: {summary.unmappedColumns.join(', ')}</li>
                ) : null}
              </ul>
              {partialFailed ? (
                <div className="customer-excel-ai-convert-modal__warn" role="status">
                  일부 구간 변환에 실패했습니다. 완료된 결과는 사용할 수 있으며, 실패 구간만 다시 시도할 수
                  있습니다.
                </div>
              ) : null}
              {summary.warnings.filter((message) => message.startsWith('다음 시트는 변환하지 않았습니다')).map((message) => (
                <p role="alert" key={message}>{message} · 해당 시트를 별도로 선택해 주세요.</p>
              ))}
              {summary.warnings.length > 0 ? (
                <details className="customer-excel-ai-convert-modal__warn">
                  <summary>변환 참고사항 {summary.warnings.length}건 보기</summary>
                  {summary.warnings.map((warning, i) => <p key={i}>{warning}</p>)}
                </details>
              ) : null}
            </div>
          ) : null}

          {previewRows.length > 0 ? (
            <div className="customer-excel-ai-convert-modal__table-wrap" aria-label="변환 미리보기 표">
              <table className="customer-excel-ai-convert-modal__table">
                <thead>
                  <tr>
                    {PREVIEW_KEYS.map((key) => (
                      <th key={key}>{labelByKey.get(key) ?? key}</th>
                    ))}
                    <th>차량 · 보험회사</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row, idx) => (
                    <tr key={`preview-${idx}`}>
                      {PREVIEW_KEYS.map((key) => (
                        <td key={key}>{row[key] ?? ''}</td>
                      ))}
                      <td>{row['carSummary'] ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
      </div>
      <footer className="customer-excel-ai-convert-modal__footer">
        <FormButton htmlType="button" variant="action" className="filter-button" disabled={busy} onClick={onClose}>
          닫기
        </FormButton>
        {partialFailed && onRetryFailed ? (
          <FormButton
            htmlType="button"
            variant="action"
            className="filter-button"
            disabled={busy}
            onClick={onRetryFailed}
          >
            실패 구간만 재시도
          </FormButton>
        ) : null}
        {result ? (
          <FormButton
            htmlType="button"
            variant="action"
            className="link-btn link-btn--compact"
            disabled={busy}
            onClick={() => downloadCustomerExcelAiConvertFile(result.fileName, result.fileBase64)}
          >
            변환된 엑셀 다운로드
          </FormButton>
        ) : null}
        <FormButton
          htmlType="button"
          variant="action"
          className="cta-button"
          disabled={busy || !result}
          onClick={onConfirmUpload}
        >
          등록 전 검토
        </FormButton>
      </footer>
    </BaseDialog>
  )
}
