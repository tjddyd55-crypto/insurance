import type { ClaimRequestListItem } from '../api/claimRequestsApi'
import { claimRequestListPreviewText } from '../utils/claimRequestListPreview'
import { claimRequestStatusBadgeClass, claimRequestStatusLabel } from '../utils/claimRequestStatusUi'

type ClaimRequestListCardProps = {
  item: ClaimRequestListItem
  active?: boolean
  stacked?: boolean
  onClick: () => void
  formatDateTime: (iso: string | null) => string
}

export default function ClaimRequestListCard({
  item,
  active = false,
  stacked = false,
  onClick,
  formatDateTime,
}: ClaimRequestListCardProps) {
  const requesterName = (stacked ? item.customerName?.trim() : '') || item.requesterName?.trim() || item.customerName?.trim() || '고객'
  const preview = claimRequestListPreviewText(item)

  return (
    <button
      type="button"
      className={`claim-request-list-card${active ? ' claim-request-list-card--active' : ''}${stacked ? ' claim-request-list-card--stacked' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <div className="claim-request-list-card__header">
        <div className="claim-request-list-card__title">
          #{item.id} {requesterName}
        </div>
        <span className={claimRequestStatusBadgeClass(item.status)}>{claimRequestStatusLabel(item.status)}</span>
      </div>
      <div className="claim-request-list-card__meta">
        {!stacked && item.customerName ? `${item.customerName} · ` : ''}{formatDateTime(item.submittedAt)} · {stacked ? '첨부' : '파일'} {item.fileCount}개
      </div>
      <div className="claim-request-list-card__body">{preview}</div>
    </button>
  )
}
