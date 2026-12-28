import { FormButton } from '../../../components/form'
import {
  status,
  scheduledRetryLabel,
  locked,
  hasScheduledAutoRetry,
  labels,
  attemptBadge,
  formatRecipient,
} from './useFax'
import {
  faxSendButtonLabel,
  shouldShowFaxSendButton,
  useFaxPanelInteraction,
} from './useFaxPanelInteraction'
import FaxSendModal from './FaxSendModal'

export default function FaxPanel({
  token,
  id,
  version = '',
  summary = false,
}: {
  token: string
  id: number
  version?: string
  summary?: boolean
}) {
  const interaction = useFaxPanelInteraction(token, id, version, summary)
  const { f, start } = interaction
  if (!f.enabled) return f.error ? <small role="alert">{f.error}</small> : null

  return (
    <div className="grid gap-2">
      {f.docs.map((d) => (
        <div key={d.request} className="flex flex-wrap items-center gap-2">
          <small>
            {d.company} ·{' '}
            <span className="inline-flex items-center gap-1">
              <span>{status(d)}</span>
              {d.last?.reason &&
              ['FAILED', 'UNKNOWN', 'CANCELED', 'PARTIAL_SUCCESS'].includes(d.last.status) ? (
                <span className="text-[var(--text-secondary)]">({d.last.reason})</span>
              ) : null}
              {scheduledRetryLabel(d.last) ? (
                <span className="text-[var(--hint-text)]">{scheduledRetryLabel(d.last)}</span>
              ) : null}
            </span>
            {f.mockMode ? ' · 모의' : ''}
          </small>
          {shouldShowFaxSendButton(d, summary, locked, hasScheduledAutoRetry) ? (
            <FormButton
              size="sm"
              variant="secondary"
              onClick={() =>
                start(d.request, undefined, hasScheduledAutoRetry(d.last))
              }
            >
              {faxSendButtonLabel(d, hasScheduledAutoRetry)}
            </FormButton>
          ) : null}
        </div>
      ))}
      {!summary && f.docs.length > 1 ? (
        <FormButton variant="secondary" onClick={() => start(0)}>
          팩스 일괄 발송
        </FormButton>
      ) : null}
      {!!f.history.length && (
        <details>
          <summary>발송내역 {f.history.length}건</summary>
          {f.history.map((j) => {
            const badge = attemptBadge(j)
            const canResend =
              !summary &&
              (hasScheduledAutoRetry(j) ||
                ['FAILED', 'CANCELED', 'UNKNOWN', 'PARTIAL_SUCCESS'].includes(
                  j.status,
                ))
            return (
              <div key={j.id} className="flex flex-wrap items-center gap-2 py-1">
                <p className="text-sm m-0">
                  {j.company} ·{' '}
                  {f.docs.some((d) => d.revision === j.revision) ? '' : '이전 PDF · '}
                  {labels[j.status] ?? j.status} {j.reason ? `· ${j.reason}` : ''} ·{' '}
                  {j.sent}/{j.pages}쪽 · {formatRecipient(j.recipient)} ·{' '}
                  {j.actor_name ? `${j.actor_name} · ` : ''}
                  {new Date(j.created_at).toLocaleString('ko-KR')}
                  {j.completed_at &&
                    ' → ' + new Date(j.completed_at).toLocaleString('ko-KR')}
                  {badge ? ` · [${badge}]` : ''}
                  {scheduledRetryLabel(j) ? ` · ${scheduledRetryLabel(j)}` : ''}
                </p>
                {canResend ? (
                  <FormButton
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      start(j.request_id, j.recipient, hasScheduledAutoRetry(j))
                    }
                  >
                    {hasScheduledAutoRetry(j) ? '지금 재전송' : '재전송'}
                  </FormButton>
                ) : null}
              </div>
            )
          })}
        </details>
      )}
      <FaxSendModal interaction={interaction} />
    </div>
  )
}