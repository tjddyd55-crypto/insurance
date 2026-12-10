import { SmsContractStatusSelect } from '../SmsContractStatusSelect'
import { useEffect, useRef } from 'react'
import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import type { SmsAiGroupState } from '../../hooks/useSmsAiGroupState'
import SmsAiGroupCustomerListModal from './SmsAiGroupCustomerListModal'

type SmsAiGroupPanelProps = {
  layout: 'pc' | 'mobile'
  aiState: SmsAiGroupState
}

function useAutosizeTextarea(value: string) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const next = Math.min(Math.max(el.scrollHeight, 44), 160)
    el.style.height = `${next}px`
  }, [value])
  return ref
}

const PLACEHOLDER = '원하는 고객 조건을 입력해 주세요.'
const EXAMPLE = '50세 이상 남성 중 상령일이 30일 이내인 고객 그룹을 만들어줘.'

export default function SmsAiGroupPanel({ layout, aiState }: SmsAiGroupPanelProps) {
  const textareaRef = useAutosizeTextarea(aiState.queryText)
  const {
    queryText,
    setQueryText,
    busy,
    error,
    preview,
    groupName,
    setGroupName,
    sendableCustomers,
    restrictedCustomers,
    needsReviewCustomers,
    needsReviewCount,
    selectedCount,
    canCreate,
    listOpen,
    listMode,
    openCustomerList,
    runPreview,
    createGroup,
    toggleExclude,
    excludedIds,
    selectAllSendable,
    selectNoneSendable,
  } = aiState

  return (
    <section className={`sms-ai-group-panel sms-ai-group-panel--${layout}`} aria-label="AI 그룹 만들기">
      <h3 className="sms-ai-group-panel__title">AI 그룹 만들기</h3>
      <p className="sms-module__muted sms-ai-group-panel__example">예: {EXAMPLE}</p>
      <SmsContractStatusSelect value={aiState.contractStatus} disabled={busy} onChange={aiState.changeContractStatus} />
      <div className="sms-ai-group-panel__composer ai-secretary-composer">
        <textarea
          ref={textareaRef}
          className="ai-secretary-input sms-ai-group-panel__textarea"
          rows={2}
          value={queryText}
          disabled={busy}
          placeholder={PLACEHOLDER}
          onChange={(e) => setQueryText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void runPreview()
            }
          }}
        />
        <FormButton htmlType="button" variant="primary" disabled={busy || !queryText.trim()} onClick={() => void runPreview()}>
          {busy ? '분석 중…' : '조건 분석'}
        </FormButton>
      </div>
      {error ? <p className="sms-module__alert sms-module__alert--error sms-ai-group-panel__message">{error}</p> : null}
      {preview && !preview.empty ? (
        <div className="sms-ai-group-panel__preview">
          <h4>적용 조건</h4>
          <ul className="sms-ai-group-panel__conditions">
            {preview.appliedConditions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="sms-ai-group-panel__counts">
            총 {preview.totalCount}명 · 발송 가능 {preview.sendableCount}명 · 제한 {preview.restrictedCount}명
            {needsReviewCount > 0 ? ` · 확인 필요 ${needsReviewCount}명` : ''}
          </p>
          {preview.medicalClassificationCounts ? (
            <p className="sms-module__muted sms-ai-group-panel__medical-hint">
              병력 미기재·미확인(기존 기록 기준) 분류 — 기재 없음 {preview.medicalClassificationCounts.notRecorded}명 · 확인 필요 {preview.medicalClassificationCounts.needsReview}명 · 기재 제외 {preview.medicalClassificationCounts.recordedExcluded}명
            </p>
          ) : null}
          {sendableCustomers.length === 0 ? (
            <p className="sms-module__muted">발송 가능한 고객이 없습니다. 제한 고객은 그룹에 넣을 수 없습니다.</p>
          ) : null}
          {preview.cappedMessage ? <p className="sms-module__muted">{preview.cappedMessage}</p> : null}
          <label className="sms-ai-group-panel__name">
            그룹명
            <FormInput value={groupName} disabled={busy} onChange={(e) => setGroupName(e.target.value)} />
          </label>
          <div className="sms-ai-group-panel__actions">
            <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => openCustomerList('sendable')}>
              고객 목록 보기
            </FormButton>
            {preview.restrictedCount > 0 ? (
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy}
                onClick={() => openCustomerList('restricted')}
              >
                제한 고객 {preview.restrictedCount}명 보기
              </FormButton>
            ) : null}
            {needsReviewCount > 0 ? (
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy}
                onClick={() => openCustomerList('needs_review')}
              >
                확인 필요 {needsReviewCount}명
              </FormButton>
            ) : null}
            <FormButton htmlType="button" disabled={busy || !canCreate} onClick={() => void createGroup()}>
              그룹 생성 ({selectedCount}명)
            </FormButton>
          </div>
        </div>
      ) : null}
      <SmsAiGroupCustomerListModal
        open={listOpen}
        mode={listMode}
        sendableCustomers={sendableCustomers}
        restrictedCustomers={restrictedCustomers}
        needsReviewCustomers={needsReviewCustomers}
        needsReviewCount={needsReviewCount}
        excludedIds={excludedIds}
        disabled={busy}
        layout={layout}
        totalCount={preview?.totalCount ?? 0}
        sendableCount={preview?.sendableCount ?? sendableCustomers.length}
        restrictedCount={preview?.restrictedCount ?? restrictedCustomers.length}
        appliedConditions={preview?.appliedConditions ?? []}
        onClose={() => aiState.setListOpen(false)}
        onConfirm={() => aiState.setListOpen(false)}
        onShowSendable={() => aiState.setListMode('sendable')}
        onShowRestricted={() => aiState.setListMode('restricted')}
        onToggleExclude={toggleExclude}
        onSelectAllSendable={selectAllSendable}
        onSelectNoneSendable={selectNoneSendable}
      />
    </section>
  )
}