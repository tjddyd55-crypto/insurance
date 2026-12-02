import { useEffect, useRef } from 'react'

import { formatCompactGender } from '../../utils/smsRecipientEligibility'
import type { SmsBulkSearchCustomer } from '../../types/smsBulkRecipient.types'
import {
  formatSmsAiGroupRestrictionBadge,
  formatSmsSangnyeongDdayDisplay,
} from '../../utils/smsAiGroupCustomerListPresentation'

type Props = {
  customers: SmsBulkSearchCustomer[]
  excludedIds: Set<number>
  disabled?: boolean
  readOnly?: boolean
  ageColumnLabel: '보험나이' | '만나이'
  headerCheckboxRef?: React.RefObject<HTMLInputElement | null>
  headerCheckboxChecked?: boolean
  headerCheckboxIndeterminate?: boolean
  onHeaderCheckboxChange?: () => void
  onToggleExclude?: (customerId: number) => void
}

export default function SmsAiGroupCustomerListTable({
  customers,
  excludedIds,
  disabled,
  readOnly = false,
  ageColumnLabel,
  headerCheckboxRef,
  headerCheckboxChecked = false,
  headerCheckboxIndeterminate = false,
  onHeaderCheckboxChange,
  onToggleExclude,
}: Props) {
  const localHeaderRef = useRef<HTMLInputElement>(null)
  const headRef = headerCheckboxRef ?? localHeaderRef

  useEffect(() => {
    const el = headRef.current
    if (!el) return
    el.indeterminate = headerCheckboxIndeterminate
  }, [headRef, headerCheckboxIndeterminate])

  return (
    <div className="sms-ai-group-list-modal__table-wrap sms-history-table-wrap">
      <table className="sms-ai-group-list-table sms-history-table">
        <thead className="sms-ai-group-list-table__head">
          <tr>
            {readOnly ? null : (
              <th scope="col" className="sms-ai-group-list-table__col-check">
                <input
                  ref={headRef}
                  type="checkbox"
                  aria-label="발송 가능 고객 전체 선택"
                  checked={headerCheckboxChecked}
                  disabled={disabled || customers.length === 0}
                  onChange={onHeaderCheckboxChange}
                />
              </th>
            )}
            <th scope="col">고객명</th>
            <th scope="col" className="sms-ai-group-list-table__col-center">
              성별
            </th>
            <th scope="col" className="sms-ai-group-list-table__col-center">
              {ageColumnLabel}
            </th>
            <th scope="col" className="sms-ai-group-list-table__col-center">
              상령일
            </th>
            <th scope="col">연락처</th>
            <th scope="col" className="sms-ai-group-list-table__col-status">
              상태
            </th>
          </tr>
        </thead>
        <tbody>
          {customers.map((row) => {
            const selected = !readOnly && !excludedIds.has(row.customerId)
            const badge = formatSmsAiGroupRestrictionBadge(row.blockedReason)
            const age =
              row.insuranceAge != null && Number.isFinite(row.insuranceAge) ? `${row.insuranceAge}세` : '-'
            return (
              <tr
                key={row.customerId}
                className={
                  readOnly
                    ? 'sms-ai-group-list-table__row--readonly'
                    : selected
                      ? ''
                      : 'sms-ai-group-list-table__row--excluded'
                }
                onClick={() => {
                  if (readOnly || disabled) return
                  onToggleExclude?.(row.customerId)
                }}
              >
                {readOnly ? null : (
                  <td className="sms-ai-group-list-table__col-check" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={disabled}
                      aria-label={`${row.name || '고객'} 선택`}
                      onChange={() => onToggleExclude?.(row.customerId)}
                    />
                  </td>
                )}
                <td className="sms-ai-group-list-table__col-name">{row.name || '-'}</td>
                <td className="sms-ai-group-list-table__col-center">
                  {formatCompactGender(row.gender, row.genderLabel)}
                </td>
                <td className="sms-ai-group-list-table__col-center">{age}</td>
                <td className="sms-ai-group-list-table__col-center">
                  {formatSmsSangnyeongDdayDisplay(row.sangnyeongDday)}
                </td>
                <td className="sms-ai-group-list-table__col-phone">{row.phoneDisplay}</td>
                <td className="sms-ai-group-list-table__col-status">
                  {badge ? (
                    <span className="sms-ai-group-list-table__badge sms-ai-group-list-table__badge--restricted">
                      {badge}
                    </span>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}