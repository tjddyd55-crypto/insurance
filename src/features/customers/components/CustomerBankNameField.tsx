import FormInput from '../../../components/form/FormInput'

export const CUSTOMER_BANK_NAME_MAX_LEN = 50

export type CustomerBankNameFieldProps = {
  value: string
  disabled?: boolean
  onChange: (next: string) => void
  idSuffix?: string
}

export function CustomerBankNameField({
  value,
  disabled,
  onChange,
  idSuffix,
}: CustomerBankNameFieldProps) {
  const inputId = `customer-bank-name${idSuffix ? `-${idSuffix}` : ''}`
  return (
    <div className="customer-bank-name-field">
      <label className="customer-bank-name-field__label field__label" htmlFor={inputId}>
        은행명
      </label>
      <FormInput
        id={inputId}
        className="field__control customer-bank-name-field__input"
        value={value}
        disabled={disabled}
        placeholder="은행명"
        maxLength={CUSTOMER_BANK_NAME_MAX_LEN}
        aria-label="은행명"
        onChange={(e) => onChange(e.target.value.slice(0, CUSTOMER_BANK_NAME_MAX_LEN))}
      />
    </div>
  )
}