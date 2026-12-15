import { formatCustomerAutoDebitDayDisplay } from '../utils/customerAutoDebitDay'
import type { CustomerNotesBag } from '../domain/types'
import { CustomerCopyButton } from './CustomerAccountNumberField'

export type CustomerAccountReadBlockProps = {
  notes: Pick<CustomerNotesBag, 'bankName' | 'accountNumber' | 'autoDebitDay'>
}

/** 상세 기본정보 — 계좌 한 줄(은행명·계좌번호 묶음 + 이체일, flex-wrap) */
export function CustomerAccountReadBlock({ notes }: CustomerAccountReadBlockProps) {
  const bankName = notes.bankName?.trim() ?? ''
  const accountNumber = notes.accountNumber?.trim() ?? ''
  const debitDisplay = formatCustomerAutoDebitDayDisplay(notes.autoDebitDay)
  const accountEmpty = !accountNumber
  const debitEmpty = !debitDisplay
  const bothCoreEmpty = accountEmpty && debitEmpty
  const showDebitColumn = !bothCoreEmpty || Boolean(bankName)

  return (
    <div className="customer-account-read">
      <div className="customer-account-read__line">
        <span className="customer-account-read__bank-account-cluster">
          {bankName ? (
            <span className="customer-account-read__bank customer-detail-read__field-value">{bankName}</span>
          ) : null}
          <span
            className={`customer-account-read__account customer-detail-read__field-value${
              accountEmpty ? ' customer-detail-read__empty' : ''
            }`}
          >
            {accountNumber || '내용 없음'}
          </span>
          {accountNumber ? (
            <CustomerCopyButton text={accountNumber} ariaLabel="계좌번호 복사" />
          ) : null}
        </span>
        {showDebitColumn ? (
          <span
            className={`customer-account-read__debit customer-detail-read__field-value${
              debitEmpty ? ' customer-detail-read__empty' : ''
            }`}
          >
            {debitDisplay || '내용 없음'}
          </span>
        ) : null}
      </div>
    </div>
  )
}