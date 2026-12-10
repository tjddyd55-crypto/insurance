import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CLIPBOARD_RESULT_EVENT } from '../../lib/clipboard'
import './ClipboardToast.css'

export function ClipboardToast() {
  const [leaving, setLeaving] = useState(false)
  const [result, setResult] = useState<{ success: boolean } | null>(null)

  useEffect(() => {
    let timer: number | undefined
    let fadeTimer: number | undefined
    const show = (event: Event) => {
      window.clearTimeout(timer)
      window.clearTimeout(fadeTimer)
      setLeaving(false)
      setResult({ success: (event as CustomEvent<boolean>).detail })
      fadeTimer = window.setTimeout(() => setLeaving(true), 1340)
      timer = window.setTimeout(() => setResult(null), 1500)
    }
    window.addEventListener(CLIPBOARD_RESULT_EVENT, show)
    return () => {
      window.clearTimeout(fadeTimer)
      window.removeEventListener(CLIPBOARD_RESULT_EVENT, show)
      window.clearTimeout(timer)
    }
  }, [])

  return createPortal(
    <div className="clipboard-toast-region" role="status" aria-live="polite" aria-atomic="true">
      {result ? <span className={leaving ? "clipboard-toast clipboard-toast--leaving" : "clipboard-toast"} key={String(result.success)}>{result.success ? '복사하였습니다.' : '복사하지 못했습니다.'}</span> : null}
    </div>,
    document.body,
  )
}
