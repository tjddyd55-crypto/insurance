import { formatCompactGender } from '../../utils/smsRecipientEligibility'
import type { SmsBulkSearchCustomer } from '../../types/smsBulkRecipient.types'
import {
  formatSmsAiGroupRestrictionBadge,
  formatSmsSangnyeongDdayDisplay,
} from '../../utils/smsAiGroupCustomerListPresentation'

type Props = {
  row: SmsBulkSearchCustomer
  selected: boolean
  disabled?: boolean
  ageColumnLabel: '보험나이' | '만나이'
  onToggleExclude: (customerId: number) => void
}

export default function SmsAiGroupCustomerListMobileRow({
  row,
  selected,
  disabled,
  ageColumnLabel,
  onToggleExclude,
}: Props) {
  const badge = formatSmsAiGroupRestrictionBadge(row.blockedReason)
  const age =
    row.insuranceAge != null && Number.isFinite(row.insuranceAge) ? `${ageColumnLabel} ${row.insuranceAge}세` : null
  const sangnyeong = formatSmsSangnyeongDdayDisplay(row.sangnyeongDday)
  const metaParts = [
    formatCompactGender(row.gender, row.genderLabel),
    age,
    sangnyeong !== '-' ? `상령일 ${sangnyeong}` : null,
  ].filter(Boolean)

  return (
    <div
      className={`sms-ai-group-list-modal__mobile-row${selected ? '' : ' sms-ai-group-list-modal__mobile-row--excluded'}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={() => {
        if (!disabled) onToggleExclude(row.customerId)
      }}
      onKeyDown={(e) => {
        if (disabled) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggleExclude(row.customerId)
        }
      }}
    >
      <div className="sms-ai-group-list-modal__mobile-line1">
        <input
          type="checkbox"
          checked={selected}
          disabled={disabled}
          aria-label={`${row.name || '고객'} 선택`}
          onClick={(e) => e.stopPropagation()}
          onChange={() => onToggleExclude(row.customerId)}
        />
        <span className="sms-ai-group-list-modal__mobile-name">{row.name || '-'}</span>
        {badge ? <span className="sms-ai-group-list-modal__mobile-badge">{badge}</span> : null}
      </div>
      <p className="sms-ai-group-list-modal__mobile-line2">{metaParts.join(' · ')}</p>
      <p className="sms-ai-group-list-modal__mobile-line3">{row.phoneDisplay}</p>
    </div>
  )
}