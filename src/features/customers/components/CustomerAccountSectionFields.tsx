import { CustomerAccountNumberField } from './CustomerAccountNumberField'
import { CustomerAutoDebitDayField } from './CustomerAutoDebitDayField'
import { CustomerBankNameField } from './CustomerBankNameField'

export type CustomerAccountSectionFieldsProps = {
  bankName: string
  accountNumber: string
  autoDebitDay: number | null
  disabled?: boolean
  idSuffix?: string
  accountNumberPlaceholder?: string
  onBankNameChange: (next: string) => void
  onAccountNumberChange: (next: string) => void
  onAutoDebitDayChange: (next: number | null) => void
}

/** 고객 기본정보 — 계좌 입력 1행: 은행명·이체일, 2행: 계좌번호(전체폭) */
export function CustomerAccountSectionFields({
  bankName,
  accountNumber,
  autoDebitDay,
  disabled,
  idSuffix,
  accountNumberPlaceholder,
  onBankNameChange,
  onAccountNumberChange,
  onAutoDebitDayChange,
}: CustomerAccountSectionFieldsProps) {
  return (
    <div className="customer-account-section-fields">
      <div className="customer-account-section-fields__row customer-account-section-fields__row--split">
        <CustomerBankNameField
          value={bankName}
          disabled={disabled}
          idSuffix={idSuffix}
          onChange={onBankNameChange}
        />
        <CustomerAutoDebitDayField
          value={autoDebitDay}
          disabled={disabled}
          idSuffix={idSuffix}
          label="이체일"
          onChange={onAutoDebitDayChange}
        />
      </div>
      <div className="customer-account-section-fields__row customer-account-section-fields__row--account">
        <span className="customer-account-section-fields__account-label field__label">계좌번호</span>
        <CustomerAccountNumberField
          value={accountNumber}
          disabled={disabled}
          idSuffix={idSuffix}
          placeholder={accountNumberPlaceholder}
          onChange={onAccountNumberChange}
        />
      </div>
    </div>
  )
}