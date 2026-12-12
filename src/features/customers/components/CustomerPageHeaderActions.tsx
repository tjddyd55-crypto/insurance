import type {
  Dispatch,
  KeyboardEvent,
  MouseEvent,
  SetStateAction,
  TouchEvent,
} from 'react'
import { FormButton } from '../../../components/form'

export type CustomerPageHeaderActionsProps = {
  isMobile: boolean
  showRegistrationActions?: boolean
  setStatusText: Dispatch<SetStateAction<string>>
  onCreateCustomer: () => void
  onCustomerRegisterInviteCopyTouchStart: (e: TouchEvent<HTMLDivElement>) => void
  onCustomerRegisterInviteCopyMouseDown: (e: MouseEvent<HTMLDivElement>) => void
  onCustomerRegisterInviteCopyClick: (e: MouseEvent<HTMLDivElement>) => void
  onCustomerRegisterInviteCopyKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void
  enterExcelSelectMode: () => void
}

function CustomerPageHeaderActions({
  isMobile,
  showRegistrationActions = true,
  setStatusText,
  onCreateCustomer,
  onCustomerRegisterInviteCopyTouchStart,
  onCustomerRegisterInviteCopyMouseDown,
  onCustomerRegisterInviteCopyClick,
  onCustomerRegisterInviteCopyKeyDown,
  enterExcelSelectMode,
}: CustomerPageHeaderActionsProps) {
  return (
    <div className="customers-page__action-row">
      {showRegistrationActions ? (<>
        <FormButton
          htmlType="button"
          variant="secondary"
          className="customers-page__action-btn customers-page__action-btn--neutral"
          onClick={onCreateCustomer}
        >
          고객 등록
        </FormButton>
        <div
          role="button"
          tabIndex={0}
          className="customers-page__action-btn customers-page__action-btn--neutral customers-page__invite-copy-btn"
          style={{ touchAction: 'manipulation' }}
          aria-label="고객등록 발송"
          title="고객등록 발송"
          onTouchStart={onCustomerRegisterInviteCopyTouchStart}
          onMouseDown={onCustomerRegisterInviteCopyMouseDown}
          onClick={onCustomerRegisterInviteCopyClick}
          onKeyDown={onCustomerRegisterInviteCopyKeyDown}
        >
          고객등록 발송
        </div>
      </>) : null}
      <FormButton
        htmlType="button"
        variant="secondary"
        className="customers-page__action-btn customers-page__action-btn--neutral"
        onClick={() => {
          if (isMobile) {
            const msg = 'PC 버전에서 가능합니다.'
            setStatusText(msg)
            return
          }
          enterExcelSelectMode()
        }}
      >
        엑셀 다운로드
      </FormButton>
    </div>
  )
}

export default CustomerPageHeaderActions
