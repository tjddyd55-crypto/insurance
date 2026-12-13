import { useState } from 'react'
import { Modal } from '../../../components/ui'
import { FormButton, FormInput } from '../../../components/form'
import { useFax, labels, status, locked } from './useFax'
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
  if (!f.enabled) return f.error ? <small role="alert">{f.error}</small> : null
  const items = f.docs.filter((d) => !mode || mode === d.request)
  const start = (request: number) => {
    open(request)
    ask(false)
    f.begin(
      f.docs.filter((d) =>
        request ? d.request === request : !d.last || d.last.status === 'FAILED',
      ),
    )
  }
  return (
    <div className="grid gap-2">
      {f.docs.map((d) => (
        <div key={d.request} className="flex flex-wrap items-center gap-2">
          <small>
            {d.company} · 모의 {status(d)}
          </small>
          {!summary && !locked(d) && (
            <FormButton
              size="sm"
              variant="secondary"
              onClick={() => start(d.request)}
            >
              {d.last ? '재발송' : '팩스 발송'}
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
          <summary>모의 발송내역 {f.history.length}건</summary>
          {f.history.map((j) => (
            <p key={j.id}>
              {j.company} ·{' '}
              {f.docs.some((d) => d.revision === j.revision)
                ? ''
                : '이전 PDF · '}
              {labels[j.status]} {j.reason} · {j.sent}/{j.pages}쪽 ·{' '}
              {j.recipient} · {new Date(j.created_at).toLocaleString('ko-KR')}{' '}
              {j.completed_at &&
                ' → ' + new Date(j.completed_at).toLocaleString('ko-KR')}
            </p>
          ))}
        </details>
      )}
      <Modal
        open={mode !== null}
        onClose={() => !f.busy && open(null)}
        ariaLabel="팩스 발송"
      >
        <div className="grid gap-3 max-h-[70vh] overflow-y-auto">
          <strong>팩스 {mode === 0 ? '일괄 ' : ''}발송 · 모의 테스트</strong>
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
          <p>{f.invalid ? '팩스번호를 확인해 주세요.' : f.message}</p>
          {f.error && <p role="alert">{f.error}</p>}
          <div className="flex gap-2">
            <FormButton
              variant="secondary"
              disabled={f.busy}
              onClick={() => (confirm ? ask(false) : open(null))}
            >
              취소
            </FormButton>
            <FormButton
              disabled={!f.ready.length || f.invalid || f.busy}
              onClick={async () => {
                if (!confirm) ask(true)
                else if (await f.send()) open(null)
              }}
            >
              {confirm ? f.ready.length + '개 보험회사 모의 발송' : '발송 확인'}
            </FormButton>
          </div>
        </div>
      </Modal>
    </div>
  )
}
