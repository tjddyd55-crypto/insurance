import { useState } from 'react'
import { Modal } from '../../../components/ui'
import { FormButton, FormInput } from '../../../components/form'
import {
  useFax,
  labels,
  status,
  locked,
  scheduledRetryLabel,
  attemptBadge,
  estimateCostLabel,
  hasScheduledAutoRetry,
  needsConfirmDuplicateForLast,
} from './useFax'

function formatRecipient(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.startsWith('02') && digits.length >= 9) {
    return digits.length === 9
      ? `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`
      : `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`
  }
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
  }
  return raw
}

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
  const f = useFax(token, id, version)
  const [mode, open] = useState<number | null>(null)
  const [confirm, ask] = useState(false)
  const [duplicateAsk, askDuplicate] = useState(false)
  const [resendNow, setResendNow] = useState(false)
  if (!f.enabled) return f.error ? <small role="alert">{f.error}</small> : null
  const items = f.docs.filter((d) => !mode || mode === d.request)
  const start = (request: number, prefill?: string, nowScheduled = false) => {
    open(request)
    ask(false)
    askDuplicate(false)
    setResendNow(nowScheduled)
    const pool = f.docs.filter((d) =>
      request
        ? d.request === request
        : !d.last ||
          d.last.status === 'FAILED' ||
          d.last.status === 'UNKNOWN' ||
          d.last.status === 'CANCELED' ||
          d.last.status === 'PARTIAL_SUCCESS',
    )
    f.begin(
      pool.map((d) =>
        prefill && d.request === request ? { ...d, recipient: prefill } : d,
      ),
    )
  }
  const totalPages = f.ready.reduce((a, d) => a + d.pages, 0)
  const totalCost =
    f.costConfirmed && f.unit != null
      ? String(f.ready.reduce((a, d) => a + d.pages, 0) * f.unit)
      : null
  return (
    <div className="grid gap-2">
      {f.docs.map((d) => (
        <div key={d.request} className="flex flex-wrap items-center gap-2">
          <small>
            {d.company} ·{' '}
            <span className="inline-flex items-center gap-1">
              <span>{status(d)}</span>
              {d.last?.reason && ['FAILED', 'UNKNOWN', 'CANCELED', 'PARTIAL_SUCCESS'].includes(d.last.status) ? (
                <span className="text-[var(--text-secondary)]">({d.last.reason})</span>
              ) : null}
              {scheduledRetryLabel(d.last) ? (
                <span className="text-[var(--hint-text)]">{scheduledRetryLabel(d.last)}</span>
              ) : null}
            </span>
            {f.mockMode ? ' · 모의' : ''}
          </small>
          {!summary && (!locked(d) || hasScheduledAutoRetry(d.last)) && (
            <FormButton
              size="sm"
              variant="secondary"
              onClick={() =>
                start(d.request, undefined, hasScheduledAutoRetry(d.last))
              }
            >
              {hasScheduledAutoRetry(d.last)
                ? '지금 재전송'
                : d.last &&
                    ['FAILED', 'CANCELED', 'UNKNOWN', 'PARTIAL_SUCCESS'].includes(
                      d.last.status,
                    )
                  ? '재발송'
                  : d.last
                    ? '재발송'
                    : '팩스 발송'}
            </FormButton>
          )}
        </div>
      ))}
      {!summary && f.docs.length > 1 && (
        <FormButton variant="secondary" onClick={() => start(0)}>
          팩스 일괄 발송
        </FormButton>
      )}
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
      <Modal
        open={mode !== null}
        onClose={() => !f.busy && open(null)}
        ariaLabel="팩스 발송"
      >
        <div className="grid gap-3 max-h-[70vh] overflow-y-auto">
          <strong>
            팩스 {mode === 0 ? '일괄 ' : ''}발송
            {f.mockMode ? ' · 모의 테스트' : ''}
          </strong>
          {f.disclaimer ? (
            <p className="text-sm text-[var(--text-secondary)]">{f.disclaimer}</p>
          ) : null}
          {items.map((d) => {
            const value = f.selected.find((x) => x.request === d.request)
            if (confirm && !value?.recipient.trim()) return null
            return (
              <div key={d.request}>
                <label>
                  <input
                    type="checkbox"
                    disabled={confirm || locked(d) || f.busy}
                    checked={!!value}
                    onChange={() =>
                      f.set(
                        value
                          ? f.selected.filter((x) => x !== value)
                          : [...f.selected, d],
                      )
                    }
                  />{' '}
                  {d.company} 청구서 · {d.pages}페이지 · {status(d)}
                </label>
                <FormInput
                  aria-label={d.company + ' 수신 팩스번호'}
                  placeholder="수신 팩스번호"
                  disabled={!value || confirm || f.busy}
                  value={value?.recipient ?? d.recipient}
                  onChange={(e) =>
                    f.set(
                      f.selected.map((x) =>
                        x === value ? { ...x, recipient: e.target.value } : x,
                      ),
                    )
                  }
                />
              </div>
            )
          })}
          {confirm &&
          f.ready.some((d) => d.last?.status === 'UNKNOWN') ? (
            <p className="text-sm text-[var(--hint-text)]" role="status">
              {f.unknownResendWarning}
            </p>
          ) : null}
          {confirm &&
          f.ready.some(
            (d) =>
              needsConfirmDuplicateForLast(d.last) &&
              d.last?.status !== 'SUCCESS',
          ) ? (
            <p className="text-sm text-[var(--hint-text)]" role="status">
              {f.riskyDuplicateConfirm}
            </p>
          ) : null}
          {duplicateAsk ? (
            <p className="text-sm text-[var(--hint-text)]" role="status">
              {f.ready.some((d) => d.last?.status === 'SUCCESS')
                ? f.duplicateSuccessConfirm
                : f.riskyDuplicateConfirm}
            </p>
          ) : null}
          {confirm ? (
            <ul className="text-sm grid gap-1">
              {f.ready.map((d) => (
                <li key={d.request}>
                  {d.company} · {formatRecipient(d.recipient)} ·{' '}
                  {d.fileName ?? '청구서.pdf'} · {d.pages}쪽 ·{' '}
                  {estimateCostLabel(d.pages, f.unit, f.costConfirmed)}
                </li>
              ))}
              <li>
                합계 {totalPages}쪽 ·{' '}
                {totalCost != null ? `예상 ${totalCost}원` : '요금 확인 필요'}
              </li>
              {f.excluded.map((d) => (
                <li key={'x' + d.request}>
                  {d.company} · 제외 (팩스번호 입력 필요)
                </li>
              ))}
            </ul>
          ) : (
            <p>{f.invalid ? '팩스번호를 확인해 주세요.' : f.message}</p>
          )}
          {f.error && <p role="alert">{f.error}</p>}
          <div className="flex gap-2">
            <FormButton
              variant="secondary"
              disabled={f.busy}
              onClick={() => {
                if (duplicateAsk) askDuplicate(false)
                else if (confirm) ask(false)
                else open(null)
              }}
            >
              취소
            </FormButton>
            <FormButton
              disabled={!f.ready.length || f.invalid || f.busy}
              onClick={async () => {
                if (!confirm) {
                  ask(true)
                  return
                }
                if (f.needsDuplicateConfirm && !duplicateAsk) {
                  askDuplicate(true)
                  return
                }
                if (await f.send(f.needsDuplicateConfirm, resendNow)) open(null)
              }}
            >
              {duplicateAsk
                ? '다시 보내기'
                : confirm
                  ? f.ready.length +
                    '개 보험회사 ' +
                    (f.mockMode ? '모의 발송' : '발송')
                  : '발송 확인'}
            </FormButton>
          </div>
        </div>
      </Modal>
    </div>
  )
}