// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { copyTextToClipboard } from '../../lib/clipboard'
import { ClipboardToast } from './ClipboardToast'

it('shows one toast from the actual copy result, and resets its lifetime on repeat', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  const writeText = vi.fn().mockResolvedValue(undefined)
  const priorClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const priorExec = Object.getOwnPropertyDescriptor(document, 'execCommand')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) })
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<ClipboardToast />))
    await act(async () => { expect(await copyTextToClipboard('first')).toBe(true) })
    expect(document.body.textContent).toContain('복사하였습니다.')
    act(() => vi.advanceTimersByTime(1300))
    await act(async () => { expect(await copyTextToClipboard('second')).toBe(true) })
    act(() => vi.advanceTimersByTime(300))
    expect(document.querySelectorAll('.clipboard-toast')).toHaveLength(1)
    writeText.mockRejectedValueOnce(new Error('clipboard rejected'))
    await act(async () => { expect(await copyTextToClipboard('third')).toBe(false) })
    expect(document.body.textContent).toContain('복사하지 못했습니다.')
    act(() => vi.advanceTimersByTime(1500))
    expect(document.querySelector('.clipboard-toast')).toBeNull()
  } finally {
    act(() => root.unmount())
    if (priorClipboard) Object.defineProperty(navigator, 'clipboard', priorClipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
    if (priorExec) Object.defineProperty(document, 'execCommand', priorExec)
    else Reflect.deleteProperty(document, 'execCommand')
    vi.useRealTimers()
  }
})
