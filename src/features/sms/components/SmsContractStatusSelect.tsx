import FormSelect from '../../../components/form/FormSelect'
import type { SmsCustomerContractScope } from '../types/smsBulkRecipient.types'

export function SmsContractStatusSelect({
  value,
  onChange,
  disabled,
}: {
  value?: SmsCustomerContractScope
  onChange: (value: SmsCustomerContractScope) => void
  disabled?: boolean
}) {
  return (
    <label className="field">
      <span className="field__label">고객 구분</span>
      <FormSelect
        value={value ?? 'CONTRACTED'}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as SmsCustomerContractScope)}
        options={[
          { value: 'CONTRACTED', label: '계약고객' },
          { value: 'UNCONTRACTED', label: '미계약고객' },
          { value: 'ALL', label: '계약·미계약 전체' },
        ]}
      />
    </label>
  )
}
