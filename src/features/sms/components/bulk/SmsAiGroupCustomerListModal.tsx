import FormButton from '../../../../components/form/FormButton'
import Modal from '../../../../components/ui/Modal'
import SmsBulkPersonRow from './SmsBulkPersonRow'
import type { SmsBulkSearchCustomer } from '../../types/smsBulkRecipient.types'

type SmsAiGroupCustomerListModalProps = {
  open: boolean
  customers: SmsBulkSearchCustomer[]
  excludedIds: Set<number>
  disabled?: boolean
  onClose: () => void
  onToggleExclude: (customerId: number) => void
  layout: 'pc' | 'mobile'
}

export default function SmsAiGroupCustomerListModal({
  open,
  customers,
  excludedIds,
  disabled,
  onClose,
  onToggleExclude,
  layout,
}: SmsAiGroupCustomerListModalProps) {
  return (
    <Modal usePortal open={open} onClose={onClose} closeOnBackdrop ariaLabel="AI 그룹 고객 목록" panelClassName="sms-ai-group-list-modal">
      <div className={`sms-ai-group-list-modal__shell sms-ai-group-list-modal__shell--${layout}`}>
        <header className="sms-ai-group-list-modal__head">
          <h2>고객 목록</h2>
          <FormButton htmlType="button" variant="secondary" aria-label="닫기" onClick={onClose}>
            ×
          </FormButton>
        </header>
        <p className="sms-module__muted">선택 해제 시 그룹에서 제외됩니다. 주민번호 등 민감 정보는 표시하지 않습니다.</p>
        <div className={`sms-ai-group-list-modal__list sms-bulk-person-list sms-ai-group-list-modal__list--${layout}`}>
          {customers.length === 0 ? (
            <p className="sms-module__muted">표시할 고객이 없습니다.</p>
          ) : (
            customers.map((row) => {
              const excluded = excludedIds.has(row.customerId)
              return (
                <SmsBulkPersonRow
                  key={row.customerId}
                  name={row.name}
                  gender={row.gender}
                  genderLabel={row.genderLabel}
                  birthDate={row.birthDate}
                  phoneDisplay={row.phoneDisplay}
                  checked={!excluded}
                  disabled={disabled}
                  insuranceAge={row.insuranceAge}
                  sangnyeongLabel={row.sangnyeongLabel}
                  trailing={
                    row.canSend ? (
                      <span className="sms-ai-group-list-modal__sendable">발송 가능</span>
                    ) : (
                      <span className="sms-ai-group-list-modal__blocked">제한</span>
                    )
                  }
                  onCheckChange={() => onToggleExclude(row.customerId)}
                />
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}