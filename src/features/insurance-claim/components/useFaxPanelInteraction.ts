import { useCallback, useState } from 'react'
import { useFax, locked, hasScheduledAutoRetry, type Doc } from './useFax'

export type FaxPanelInteraction = ReturnType<typeof useFaxPanelInteraction>

export function faxSendButtonLabel(
  d: Doc,
  hasScheduledAutoRetryFn: typeof hasScheduledAutoRetry,
): string {
  if (hasScheduledAutoRetryFn(d.last)) return '지금 재전송'
  if (
    d.last &&
    ['FAILED', 'CANCELED', 'UNKNOWN', 'PARTIAL_SUCCESS'].includes(d.last.status)
  ) {
    return '재발송'
  }
  if (d.last) return '재발송'
  return '팩스 발송'
}

export function shouldShowFaxSendButton(
  d: Doc,
  summary: boolean,
  lockedFn: typeof locked,
  hasScheduledAutoRetryFn: typeof hasScheduledAutoRetry,
): boolean {
  return !summary && (!lockedFn(d) || hasScheduledAutoRetryFn(d.last))
}

export function useFaxPanelInteraction(
  token: string,
  id: number,
  version: string,
  summary = false,
) {
  const f = useFax(token, id, version)
  const [mode, open] = useState<number | null>(null)
  const [confirm, ask] = useState(false)
  const [duplicateAsk, askDuplicate] = useState(false)
  const [resendNow, setResendNow] = useState(false)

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

  const closeModal = useCallback(() => {
    if (!f.busy) open(null)
  }, [f.busy])

  const items = f.docs.filter((d) => !mode || mode === d.request)
  const totalPages = f.ready.reduce((a, d) => a + d.pages, 0)
  const totalCost =
    f.costConfirmed && f.unit != null && f.unit > 0
      ? String(f.ready.reduce((a, d) => a + d.pages, 0) * f.unit)
      : null

  const getDocForRequest = useCallback(
    (requestId: number) => f.docs.find((d) => d.request === requestId),
    [f.docs],
  )

  return {
    f,
    summary,
    mode,
    open,
    confirm,
    ask,
    duplicateAsk,
    askDuplicate,
    resendNow,
    setResendNow,
    start,
    closeModal,
    items,
    totalPages,
    totalCost,
    getDocForRequest,
  }
}