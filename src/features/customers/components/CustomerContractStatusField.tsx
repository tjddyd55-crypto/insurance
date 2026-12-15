import FormSelect from '../../../components/form/FormSelect'
import type { CustomerContractStatus } from '../domain/types'

export function CustomerContractStatusField({
  value,
  onChange,
  disabled,
}: {
  disabled?: boolean
  value: CustomerContractStatus
  onChange: (value: CustomerContractStatus) => void
}) {
  return (
    <label className="field customer-contract-status-field">
      <span className="field__label">계약 구분</span>
      <FormSelect
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as CustomerContractStatus)}
        options={[
          { value: 'CONTRACTED', label: '계약고객' },
          { value: 'UNCONTRACTED', label: '미계약고객' },
        ]}
      />
    </label>
  )
}
