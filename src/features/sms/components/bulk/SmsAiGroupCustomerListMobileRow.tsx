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
  readOnly?: boolean
  ageColumnLabel: '보험나이' | '만나이'
  onToggleExclude?: (customerId: number) => void
}

export default function SmsAiGroupCustomerListMobileRow({
  row,
  selected,
  disabled,
  readOnly = false,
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

  const interactive = !readOnly && !disabled

  return (
    <div
      className={`sms-ai-group-list-modal__mobile-row${
        readOnly
          ? ' sms-ai-group-list-modal__mobile-row--readonly'
          : selected
            ? ''
            : ' sms-ai-group-list-modal__mobile-row--excluded'
      }`}
      role={readOnly ? 'listitem' : 'button'}
      tabIndex={interactive ? 0 : -1}
      onClick={() => {
        if (interactive) onToggleExclude?.(row.customerId)
      }}
      onKeyDown={(e) => {
        if (!interactive) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggleExclude?.(row.customerId)
        }
      }}
    >
      <div className="sms-ai-group-list-modal__mobile-line1">
        {readOnly ? null : (
          <input
            type="checkbox"
            checked={selected}
            disabled={disabled}
            aria-label={`${row.name || '고객'} 선택`}
            onClick={(e) => e.stopPropagation()}
            onChange={() => onToggleExclude?.(row.customerId)}
          />
        )}
        <span className="sms-ai-group-list-modal__mobile-name">{row.name || '-'}</span>
        {badge ? <span className="sms-ai-group-list-modal__mobile-badge">{badge}</span> : null}
      </div>
      <p className="sms-ai-group-list-modal__mobile-line2">{metaParts.join(' · ')}</p>
      <p className="sms-ai-group-list-modal__mobile-line3">{row.phoneDisplay}</p>
    </div>
  )
}