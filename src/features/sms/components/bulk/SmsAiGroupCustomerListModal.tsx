import { useMemo, useRef, useState } from 'react'

import FormButton from '../../../../components/form/FormButton'
import Modal from '../../../../components/ui/Modal'
import type { SmsBulkSearchCustomer } from '../../types/smsBulkRecipient.types'
import {
  inferAiSmsGroupAgeColumnLabel,
  pageSlice,
  SMS_AI_GROUP_LIST_PAGE_SIZE,
  summarizeAiSmsGroupListSelection,
} from '../../utils/smsAiGroupCustomerListPresentation'
import SmsAiGroupCustomerListMobileRow from './SmsAiGroupCustomerListMobileRow'
import SmsAiGroupCustomerListTable from './SmsAiGroupCustomerListTable'

type ListMode = 'sendable' | 'restricted' | 'needs_review'

type SmsAiGroupCustomerListModalProps = {
  open: boolean
  mode: ListMode
  sendableCustomers: SmsBulkSearchCustomer[]
  restrictedCustomers: SmsBulkSearchCustomer[]
  needsReviewCustomers?: SmsBulkSearchCustomer[]
  needsReviewCount?: number
  excludedIds: Set<number>
  disabled?: boolean
  layout: 'pc' | 'mobile'
  totalCount: number
  sendableCount: number
  restrictedCount: number
  appliedConditions: string[]
  onClose: () => void
  onConfirm: () => void
  onShowSendable: () => void
  onShowRestricted: () => void
  onToggleExclude: (customerId: number) => void
  onSelectAllSendable: () => void
  onSelectNoneSendable: () => void
}

export default function SmsAiGroupCustomerListModal({
  open,
  mode,
  sendableCustomers,
  restrictedCustomers,
  needsReviewCustomers = [],
  needsReviewCount = 0,
  excludedIds,
  disabled,
  layout,
  totalCount,
  sendableCount,
  restrictedCount,
  appliedConditions,
  onClose,
  onConfirm,
  onShowSendable,
  onShowRestricted,
  onToggleExclude,
  onSelectAllSendable,
  onSelectNoneSendable,
}: SmsAiGroupCustomerListModalProps) {
  const ageColumnLabel = useMemo(() => inferAiSmsGroupAgeColumnLabel(appliedConditions), [appliedConditions])
  const selection = useMemo(
    () => summarizeAiSmsGroupListSelection(sendableCustomers, excludedIds),
    [excludedIds, sendableCustomers],
  )
  const readOnly = mode === 'restricted' || mode === 'needs_review'
  const activeCustomers =
    mode === 'restricted'
      ? restrictedCustomers
      : mode === 'needs_review'
        ? needsReviewCustomers
        : sendableCustomers
  const listKey = `${mode}:${sendableCustomers.length}:${restrictedCustomers.length}:${needsReviewCustomers.length}`
  const [pageState, setPageState] = useState({ key: listKey, page: 0 })
  const page = pageState.key === listKey ? pageState.page : 0
  const paging = pageSlice(activeCustomers, page, SMS_AI_GROUP_LIST_PAGE_SIZE)
  const headerCheckboxRef = useRef<HTMLInputElement>(null)

  const setPage = (next: number) => {
    setPageState({ key: listKey, page: next })
  }

  const handleHeaderCheckboxChange = () => {
    if (selection.allDisplayedSelected || selection.someDisplayedSelected) {
      onSelectNoneSendable()
    } else {
      onSelectAllSendable()
    }
  }

  return (
    <Modal
      usePortal
      open={open}
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabel="AI 그룹 고객 목록"
      panelClassName="customer-ui-modal-panel sms-ai-group-list-modal-panel"
      verticalAnchor="top"
    >
      <div className={`sms-ai-group-list-modal sms-ai-group-list-modal--${layout}`}>
        <header className="sms-ai-group-list-modal__header">
          <div className="sms-ai-group-list-modal__title-row">
            <h2 className="sms-ai-group-list-modal__title">
              {mode === 'needs_review' ? '병력 확인 필요 고객' : readOnly ? '제한 고객' : '발송 가능 고객'}
            </h2>
            <FormButton htmlType="button" variant="secondary" aria-label="닫기" onClick={onClose}>
              ×
            </FormButton>
          </div>
          <p className="sms-module__muted sms-ai-group-list-modal__guide">
            {mode === 'needs_review'
              ? '병력 기록이 모호해 자동 포함되지 않은 고객입니다. 읽기 전용으로만 확인할 수 있으며 그룹에는 넣지 않습니다. 의료 원문은 표시하지 않습니다.'
              : readOnly
                ? '발송 제한 고객은 그룹에 넣을 수 없습니다. 사유만 확인할 수 있습니다.'
                : '발송 가능 고객만 선택할 수 있습니다. 체크를 해제하면 그룹에서 빠집니다. 주민번호 등 민감 정보는 표시하지 않습니다.'}
            {!readOnly && paging.pageCount > 1
              ? ' 목록이 여러 페이지여도 전체 선택과 해제는 발송 가능 고객 전체에 적용됩니다.'
              : ''}
          </p>
          <dl className="sms-ai-group-list-modal__stats">
            <div>
              <dt>조회</dt>
              <dd>{totalCount}명</dd>
            </div>
            <div>
              <dt>발송 가능</dt>
              <dd>{sendableCount}명</dd>
            </div>
            <div>
              <dt>제한</dt>
              <dd>
                {restrictedCount > 0 ? (
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    onClick={readOnly ? onShowSendable : onShowRestricted}
                  >
                    {readOnly ? '발송 가능 고객 보기' : `제한 고객 ${restrictedCount}명 보기`}
                  </FormButton>
                ) : (
                  '0명'
                )}
              </dd>
            </div>
            {readOnly ? null : (
              <div>
                <dt>선택</dt>
                <dd>{selection.selectedCount}명</dd>
              </div>
            )}
          </dl>
        </header>

        <div className="sms-ai-group-list-modal__body">
          {activeCustomers.length === 0 ? (
            <p className="sms-module__muted sms-ai-group-list-modal__empty">
              {mode === 'needs_review'
              ? '확인 필요 고객이 없습니다.'
              : readOnly
                ? '제한 고객이 없습니다.'
                : '발송 가능한 고객이 없습니다.'}
            </p>
          ) : layout === 'pc' ? (
            <SmsAiGroupCustomerListTable
              customers={paging.pageItems}
              excludedIds={excludedIds}
              disabled={disabled}
              readOnly={readOnly}
              ageColumnLabel={ageColumnLabel}
              headerCheckboxRef={headerCheckboxRef}
              headerCheckboxChecked={selection.allDisplayedSelected}
              headerCheckboxIndeterminate={selection.someDisplayedSelected}
              onHeaderCheckboxChange={handleHeaderCheckboxChange}
              onToggleExclude={onToggleExclude}
            />
          ) : (
            <div className="sms-ai-group-list-modal__mobile-list" role="list">
              {paging.pageItems.map((row) => (
                <SmsAiGroupCustomerListMobileRow
                  key={row.customerId}
                  row={row}
                  selected={!excludedIds.has(row.customerId)}
                  disabled={disabled}
                  readOnly={readOnly}
                  ageColumnLabel={ageColumnLabel}
                  onToggleExclude={onToggleExclude}
                />
              ))}
            </div>
          )}
        </div>

        {paging.pageCount > 1 ? (
          <div className="sms-ai-group-list-modal__pager">
            <FormButton
              htmlType="button"
              variant="secondary"
              size="sm"
              disabled={paging.pageIndex === 0}
              onClick={() => setPage(paging.pageIndex - 1)}
            >
              이전
            </FormButton>
            <span>
              {paging.pageIndex + 1} / {paging.pageCount}
            </span>
            <FormButton
              htmlType="button"
              variant="secondary"
              size="sm"
              disabled={paging.pageIndex >= paging.pageCount - 1}
              onClick={() => setPage(paging.pageIndex + 1)}
            >
              다음
            </FormButton>
          </div>
        ) : null}

        <footer className="sms-ai-group-list-modal__footer">
          <span className="sms-ai-group-list-modal__footer-count">
            {mode === 'needs_review'
              ? `확인 필요 ${needsReviewCount}명`
              : readOnly
                ? `제한 ${restrictedCount}명`
                : `선택 ${selection.selectedCount}명`}
          </span>
          <div className="sms-ai-group-list-modal__footer-actions">
            {readOnly ? (
              <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={onClose}>
                닫기
              </FormButton>
            ) : (
              <>
                <FormButton
                  htmlType="button"
                  variant="secondary"
                  disabled={disabled || sendableCustomers.length === 0}
                  onClick={onSelectAllSendable}
                >
                  전체 선택
                </FormButton>
                <FormButton
                  htmlType="button"
                  variant="secondary"
                  disabled={disabled || selection.noneDisplayedSelected}
                  onClick={onSelectNoneSendable}
                >
                  전체 해제
                </FormButton>
                <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={onClose}>
                  취소
                </FormButton>
                <FormButton htmlType="button" variant="primary" disabled={disabled} onClick={onConfirm}>
                  선택 완료
                </FormButton>
              </>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  )
}
