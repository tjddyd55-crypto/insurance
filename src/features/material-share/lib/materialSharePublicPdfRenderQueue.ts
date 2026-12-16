export type PdfRenderTaskLike = { cancel: () => void; promise: Promise<unknown> }

export type MaterialSharePdfPageRenderFn = (
  isCurrent: () => boolean,
) => Promise<PdfRenderTaskLike | null | undefined>

type PageEntry = {
  tail: Promise<void>
  activeTask: PdfRenderTaskLike | null
  latestGeneration: number
}

/**
 * Per-page render serialization: at most one in-flight pdf.js render per page.
 * Superseding enqueue cancels the active render task; the chain awaits settlement
 * before the next paint. Stale work is dropped via `isCurrent()` inside `render`.
 */
export function createMaterialSharePublicPdfRenderQueue() {
  const pages = new Map<number, PageEntry>()

  function enqueue(pageNum: number, render: MaterialSharePdfPageRenderFn): Promise<void> {
    let entry = pages.get(pageNum)
    if (!entry) {
      entry = { tail: Promise.resolve(), activeTask: null, latestGeneration: 0 }
      pages.set(pageNum, entry)
    }

    const generation = ++entry.latestGeneration
    const isCurrent = () => pages.get(pageNum)?.latestGeneration === generation

    if (entry.activeTask) {
      try {
        entry.activeTask.cancel()
      } catch {
        /* ignore */
      }
    }

    const run = entry.tail.then(async () => {
      const current = pages.get(pageNum)
      if (!current || !isCurrent()) return

      if (current.activeTask) {
        try {
          await current.activeTask.promise
        } catch {
          /* cancelled */
        }
        current.activeTask = null
      }

      if (!isCurrent()) return

      const task = await render(isCurrent)
      if (!task) return

      if (!isCurrent()) {
        try {
          task.cancel()
        } catch {
          /* ignore */
        }
        try {
          await task.promise
        } catch {
          /* cancelled */
        }
        return
      }

      current.activeTask = task
      try {
        await task.promise
      } catch {
        /* cancelled */
      } finally {
        if (current.activeTask === task) {
          current.activeTask = null
        }
      }
    })

    entry.tail = run.catch(() => {})
    return run
  }

  function cancelAll() {
    for (const entry of pages.values()) {
      entry.latestGeneration += 1
      if (entry.activeTask) {
        try {
          entry.activeTask.cancel()
        } catch {
          /* ignore */
        }
      }
    }
    pages.clear()
  }

  return { enqueue, cancelAll }
}

export type MaterialSharePublicPdfRenderQueue = ReturnType<
  typeof createMaterialSharePublicPdfRenderQueue
>