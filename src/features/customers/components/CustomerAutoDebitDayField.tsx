import { FormSelect } from '../../../components/form'
import {
  autoDebitDayFromFormSelectValue,
  autoDebitDayToFormSelectValue,
  CUSTOMER_AUTO_DEBIT_DAY_FORM_OPTIONS,
} from '../utils/customerAutoDebitDay'

export type CustomerAutoDebitDayFieldProps = {
  value: number | null
  disabled?: boolean
  onChange: (next: number | null) => void
  idSuffix?: string
  /** 기본: 자동이체일 — 계좌 섹션에서는 이체일 */
  label?: string
}

export function CustomerAutoDebitDayField({
  value,
  disabled,
  onChange,
  idSuffix,
  label = '자동이체일',
}: CustomerAutoDebitDayFieldProps) {
  const selectId = `customer-auto-debit-day${idSuffix ? `-${idSuffix}` : ''}`
  return (
    <div className="customer-auto-debit-day">
      <label className="customer-auto-debit-day__label field__label" htmlFor={selectId}>
        {label}
      </label>
      <FormSelect
        id={selectId}
        className="field__control customer-auto-debit-day__select"
        disabled={disabled}
        value={autoDebitDayToFormSelectValue(value)}
        options={CUSTOMER_AUTO_DEBIT_DAY_FORM_OPTIONS}
        onChange={(e) => onChange(autoDebitDayFromFormSelectValue(e.target.value))}
      />
    </div>
  )
}