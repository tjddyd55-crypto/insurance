import { formatCompactGender } from '../../utils/smsRecipientEligibility'
import { formatSmsPersonBirthDisplay } from '../../utils/formatSmsPersonBirthDisplay'
import { createSmsBulkPersonRowHandlers } from '../../utils/smsBulkPersonRowInteraction'

import type { ReactNode } from 'react'

type Props = {
  name: string
  gender: 'male' | 'female' | null
  genderLabel: string
  birthDate: string | null
  phoneDisplay: string
  insuranceAge?: number | null
  sangnyeongLabel?: string | null
  trailing?: ReactNode
  checked: boolean
  disabled?: boolean
  onCheckChange: () => void
}

export default function SmsBulkPersonRow({
  name,
  gender,
  genderLabel,
  birthDate,
  phoneDisplay,
  insuranceAge,
  sangnyeongLabel,
  trailing,
  checked,
  disabled,
  onCheckChange,
}: Props) {
  const { handleRowClick, handleCheckboxClick, handleCheckboxChange, handleRowKeyDown } =
    createSmsBulkPersonRowHandlers(onCheckChange, disabled)

  return (
    <div
      className="sms-bulk-person-row"
      role="checkbox"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onClick={handleRowClick}
      onKeyDown={handleRowKeyDown}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onClick={handleCheckboxClick}
        onChange={handleCheckboxChange}
        aria-label={`${name || '고객'} 선택`}
      />
      <span className="sms-bulk-person-row__name">{name || '-'}</span>
      <span className="sms-bulk-person-row__details">
        <span className="sms-bulk-person-row__meta">
          {formatCompactGender(gender, genderLabel)}
          {insuranceAge != null ? ` · 보험나이 ${insuranceAge}` : ''}
          {sangnyeongLabel ? ` · ${sangnyeongLabel}` : ''} · {formatSmsPersonBirthDisplay(birthDate, true)}
        </span>
        <span className="sms-bulk-person-row__phone">{phoneDisplay}</span>
      </span>
      {trailing ? <span className="sms-bulk-person-row__trailing">{trailing}</span> : null}
    </div>
  )
}
