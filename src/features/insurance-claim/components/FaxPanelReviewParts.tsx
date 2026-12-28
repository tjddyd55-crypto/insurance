import type { ReactNode } from 'react'
import { FormButton } from '../../../components/form'
import {
  status,
  scheduledRetryLabel,
  locked,
  hasScheduledAutoRetry,
} from './useFax'
import {
  faxSendButtonLabel,
  shouldShowFaxSendButton,
  useFaxPanelInteraction,
} from './useFaxPanelInteraction'
import FaxSendModal from './FaxSendModal'
import { FaxPanelBulkFooter } from './FaxPanelBulkFooter'
import {
  FaxReviewInteractionContext,
  useFaxReviewInteraction,
} from './useFaxReviewInteraction'

type ProviderProps = {
  token: string
  id: number
  version?: string
  children: ReactNode
}

/** 최종 확인 단계: 팩스 상태·발송 버튼은 카드 안, 일괄·내역·모달은 카드 아래 */
export function FaxPanelReviewProvider({
  token,
  id,
  version = '',
  children,
}: ProviderProps) {
  const interaction = useFaxPanelInteraction(token, id, version, false)
  const { f } = interaction

  if (!f.enabled) {
    return (
      <>
        {children}
        {f.error ? <small role="alert">{f.error}</small> : null}
      </>
    )
  }

  return (
    <FaxReviewInteractionContext.Provider value={interaction}>
      {children}
      <FaxPanelBulkFooter
        interaction={interaction}
        className="claim-case-review__fax-footer"
      />
      <FaxSendModal interaction={interaction} />
    </FaxReviewInteractionContext.Provider>
  )
}

type FaxDocPartsProps = {
  requestId: number
}

export function ClaimReviewFaxStatusBadge({ requestId }: FaxDocPartsProps) {
  const interaction = useFaxReviewInteraction()
  if (!interaction) return null
  const d = interaction.getDocForRequest(requestId)
  if (!d) return null
  const { f } = interaction

  return (
    <span
      className="claim-case-review__fax-status"
      title={
        d.last?.reason &&
        ['FAILED', 'UNKNOWN', 'CANCELED', 'PARTIAL_SUCCESS'].includes(d.last.status)
          ? d.last.reason
          : undefined
      }
    >
      <span className="claim-case-review__fax-status-label">팩스</span>
      <span className="claim-case-review__fax-status-value">{status(d)}</span>
      {d.last?.reason &&
      ['FAILED', 'UNKNOWN', 'CANCELED', 'PARTIAL_SUCCESS'].includes(d.last.status) ? (
        <span className="claim-case-review__fax-status-reason">({d.last.reason})</span>
      ) : null}
      {scheduledRetryLabel(d.last) ? (
        <span className="claim-case-review__fax-status-retry">{scheduledRetryLabel(d.last)}</span>
      ) : null}
      {f.mockMode ? (
        <span className="claim-case-review__fax-status-mock">모의</span>
      ) : null}
    </span>
  )
}

export function ClaimReviewFaxSendButton({ requestId }: FaxDocPartsProps) {
  const interaction = useFaxReviewInteraction()
  if (!interaction) return null
  const d = interaction.getDocForRequest(requestId)
  if (!d) return null
  if (
    !shouldShowFaxSendButton(d, interaction.summary, locked, hasScheduledAutoRetry)
  ) {
    return null
  }

  return (
    <FormButton
      size="sm"
      variant="secondary"
      className="claim-case-review__fax-send-btn"
      onClick={() =>
        interaction.start(d.request, undefined, hasScheduledAutoRetry(d.last))
      }
    >
      {faxSendButtonLabel(d, hasScheduledAutoRetry)}
    </FormButton>
  )
}