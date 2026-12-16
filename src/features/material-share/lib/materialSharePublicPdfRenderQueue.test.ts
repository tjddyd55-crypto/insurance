import { describe, expect, it, vi } from 'vitest'

import {
  createMaterialSharePublicPdfRenderQueue,
  type PdfRenderTaskLike,
} from './materialSharePublicPdfRenderQueue'

function delayedTask(): PdfRenderTaskLike & { finish: () => void; cancelFn: ReturnType<typeof vi.fn> } {
  let finish!: () => void
  const promise = new Promise<void>((resolve) => {
    finish = resolve
  })
  const cancelFn = vi.fn(() => finish())
  return { promise, cancel: cancelFn, finish, cancelFn }
}

describe('createMaterialSharePublicPdfRenderQueue', () => {
  it('drops stale work and runs only the latest render for a page', async () => {
    const q = createMaterialSharePublicPdfRenderQueue()
    const painted: number[] = []
    const first = delayedTask()

    const firstRun = q.enqueue(1, async (isCurrent) => {
      await Promise.resolve()
      if (!isCurrent()) return null
      painted.push(1)
      return first
    })
    const secondRun = q.enqueue(1, async (isCurrent) => {
      if (!isCurrent()) return null
      painted.push(2)
      return { promise: Promise.resolve(), cancel: vi.fn() }
    })

    await Promise.all([firstRun, secondRun])
    expect(painted).toEqual([2])
    expect(first.cancelFn).not.toHaveBeenCalled()
  })

  it('cancels an active pdf.js task when the same page is scheduled again', async () => {
    const q = createMaterialSharePublicPdfRenderQueue()
    const first = delayedTask()

    void q.enqueue(1, async () => first)
    await Promise.resolve()
    await Promise.resolve()

    const chain = q.enqueue(1, async (isCurrent) => {
      if (!isCurrent()) return null
      return { promise: Promise.resolve(), cancel: vi.fn() }
    })
    await Promise.resolve()
    expect(first.cancelFn).toHaveBeenCalled()

    first.finish()
    await chain
  })

  it('does not cancel renders on other pages', async () => {
    const q = createMaterialSharePublicPdfRenderQueue()
    const page1 = delayedTask()
    const page2 = delayedTask()

    void q.enqueue(1, async () => page1)
    void q.enqueue(2, async () => page2)
    await Promise.resolve()
    await Promise.resolve()

    expect(page1.cancelFn).not.toHaveBeenCalled()
    expect(page2.cancelFn).not.toHaveBeenCalled()

    page1.finish()
    page2.finish()
  })
})