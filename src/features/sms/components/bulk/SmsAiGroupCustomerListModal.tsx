import { useMemo, useRef } from 'react'

import FormButton from '../../../../components/form/FormButton'
import Modal from '../../../../components/ui/Modal'
import type { SmsBulkSearchCustomer } from '../../types/smsBulkRecipient.types'
import {
  inferAiSmsGroupAgeColumnLabel,
  summarizeAiSmsGroupListSelection,
} from '../../utils/smsAiGroupCustomerListPresentation'
import SmsAiGroupCustomerListMobileRow from './SmsAiGroupCustomerListMobileRow'
import SmsAiGroupCustomerListTable from './SmsAiGroupCustomerListTable'

type SmsAiGroupCustomerListModalProps = {
  open: boolean
  customers: SmsBulkSearchCustomer[]
  excludedIds: Set<number>
  disabled?: boolean
  layout: 'pc' | 'mobile'
  totalCount: number
  listedCount?: number
  capped?: boolean
  cappedMessage?: string | null
  appliedConditions: string[]
  onClose: () => void
  onConfirm: () => void
  onToggleExclude: (customerId: number) => void
  onSelectAllDisplayed: () => void
  onSelectNoneDisplayed: () => void
}

export default function SmsAiGroupCustomerListModal({
  open,
  customers,
  excludedIds,
  disabled,
  layout,
  totalCount,
  listedCount,
  capped,
  cappedMessage,
  appliedConditions,
  onClose,
  onConfirm,
  onToggleExclude,
  onSelectAllDisplayed,
  onSelectNoneDisplayed,
}: SmsAiGroupCustomerListModalProps) {
  const ageColumnLabel = useMemo(() => inferAiSmsGroupAgeColumnLabel(appliedConditions), [appliedConditions])
  const selection = useMemo(
    () => summarizeAiSmsGroupListSelection(customers, excludedIds),
    [customers, excludedIds],
  )
  const headerCheckboxRef = useRef<HTMLInputElement>(null)
  const displayedCount = customers.length
  const listed = listedCount ?? displayedCount
  const showListedVsTotal = capped || totalCount > displayedCount

  const handleHeaderCheckboxChange = () => {
    if (selection.allDisplayedSelected || selection.someDisplayedSelected) {
      onSelectNoneDisplayed()
    } else {
      onSelectAllDisplayed()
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
            <h2 className="sms-ai-group-list-modal__title">고객 목록</h2>
            <FormButton htmlType="button" variant="secondary" aria-label="닫기" onClick={onClose}>
              ×
            </FormButton>
          </div>
          <p className="sms-module__muted sms-ai-group-list-modal__guide">
            체크 해제 시 그룹에서 제외됩니다. 주민번호 등 민감 정보는 표시하지 않습니다.
            {showListedVsTotal ? (
              <>
                {' '}
                조건 일치 {totalCount}명 중 아래 {listed}명만 표시됩니다. 전체 선택은 표시된 고객에만 적용됩니다.
              </>
            ) : null}
          </p>
          {cappedMessage ? <p className="sms-module__muted sms-ai-group-list-modal__cap">{cappedMessage}</p> : null}
          <dl className="sms-ai-group-list-modal__stats">
            <div>
              <dt>조회</dt>
              <dd>
                {showListedVsTotal ? `${totalCount}명 (표시 ${displayedCount}명)` : `${totalCount}명`}
              </dd>
            </div>
            <div>
              <dt>발송 가능</dt>
              <dd>{selection.displayedSendableCount}명</dd>
            </div>
            <div>
              <dt>제한</dt>
              <dd>{selection.displayedRestrictedCount}명</dd>
            </div>
            <div>
              <dt>선택</dt>
              <dd>{selection.selectedCount}명</dd>
            </div>
          </dl>
        </header>

        <div className="sms-ai-group-list-modal__body">
          {customers.length === 0 ? (
            <p className="sms-module__muted sms-ai-group-list-modal__empty">표시할 고객이 없습니다.</p>
          ) : layout === 'pc' ? (
            <SmsAiGroupCustomerListTable
              customers={customers}
              excludedIds={excludedIds}
              disabled={disabled}
              ageColumnLabel={ageColumnLabel}
              headerCheckboxRef={headerCheckboxRef}
              headerCheckboxChecked={selection.allDisplayedSelected}
              headerCheckboxIndeterminate={selection.someDisplayedSelected}
              onHeaderCheckboxChange={handleHeaderCheckboxChange}
              onToggleExclude={onToggleExclude}
            />
          ) : (
            <div className="sms-ai-group-list-modal__mobile-list" role="list">
              {customers.map((row) => (
                <SmsAiGroupCustomerListMobileRow
                  key={row.customerId}
                  row={row}
                  selected={!excludedIds.has(row.customerId)}
                  disabled={disabled}
                  ageColumnLabel={ageColumnLabel}
                  onToggleExclude={onToggleExclude}
                />
              ))}
            </div>
          )}
        </div>

        <footer className="sms-ai-group-list-modal__footer">
          <span className="sms-ai-group-list-modal__footer-count">선택 {selection.selectedCount}명</span>
          <div className="sms-ai-group-list-modal__footer-actions">
            <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={onClose}>
              취소
            </FormButton>
            <FormButton htmlType="button" variant="primary" disabled={disabled} onClick={onConfirm}>
              선택 완료
            </FormButton>
          </div>
        </footer>
      </div>
    </Modal>
  )
}