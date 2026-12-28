import { FormButton } from '../../../components/form'
import {
  labels,
  scheduledRetryLabel,
  attemptBadge,
  formatRecipient,
  hasScheduledAutoRetry,
} from './useFax'
import type { FaxPanelInteraction } from './useFaxPanelInteraction'

type Props = {
  interaction: FaxPanelInteraction
  className?: string
}

/** 일괄 발송·발송내역 — 최종 확인 단계 카드 목록 아래 배치용 */
export function FaxPanelBulkFooter({ interaction, className }: Props) {
  const { f, summary, start } = interaction
  if (!f.enabled) return f.error ? <small role="alert">{f.error}</small> : null

  return (
    <div className={className ?? 'grid gap-2'}>
      {!summary && f.docs.length > 1 ? (
        <FormButton variant="secondary" onClick={() => start(0)}>
          팩스 일괄 발송
        </FormButton>
      ) : null}
      {!!f.history.length && (
        <details className="claim-case-review__fax-history">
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
              <div key={j.id} className="claim-case-review__fax-history-row">
                <p className="claim-case-review__fax-history-line">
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
    </div>
  )
}