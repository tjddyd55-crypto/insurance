import { Modal } from '../../../components/ui'
import { FormButton, FormInput } from '../../../components/form'
import {
  status,
  locked,
  estimateCostLabel,
  formatRecipient,
  needsConfirmDuplicateForLast,
} from './useFax'
import type { FaxPanelInteraction } from './useFaxPanelInteraction'

type Props = {
  interaction: FaxPanelInteraction
}

export default function FaxSendModal({ interaction }: Props) {
  const {
    f,
    mode,
    closeModal,
    confirm,
    ask,
    duplicateAsk,
    askDuplicate,
    resendNow,
    items,
    totalPages,
    totalCost,
    open,
  } = interaction

  return (
    <Modal open={mode !== null} onClose={closeModal} ariaLabel="팩스 발송">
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
        {confirm && f.ready.some((d) => d.last?.status === 'UNKNOWN') ? (
          <p className="text-sm text-[var(--hint-text)]" role="status">
            {f.unknownResendWarning}
          </p>
        ) : null}
        {confirm &&
        f.ready.some(
          (d) =>
            needsConfirmDuplicateForLast(d.last) && d.last?.status !== 'SUCCESS',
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
              else closeModal()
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
  )
}