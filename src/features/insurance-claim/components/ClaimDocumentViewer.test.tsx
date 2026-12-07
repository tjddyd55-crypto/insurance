// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const renderMock = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
const getPageMock = vi.fn(async () => ({
  getViewport: ({ scale }: { scale: number; rotation?: number }) => ({
    width: 200 * scale,
    height: 300 * scale,
  }),
  render: renderMock,
}))
const destroyMock = vi.fn()

vi.mock('pdfjs-dist', () => ({
  getDocument: vi.fn(() => ({
    promise: Promise.resolve({
      numPages: 3,
      destroy: destroyMock,
      getPage: getPageMock,
    }),
  })),
}))

vi.mock('../../../lib/pdfjs/setupWorker', () => ({ setupPdfWorker: vi.fn() }))
vi.mock('../../../lib/pdfjs/pdfDocumentInitParams', () => ({
  getPdfJsCmapAndStandardFontUrls: () => ({}),
}))
vi.mock('../../pdf-engine/lib/pdfArrayBuffer', () => ({
  copyPdfBytesForPdfJs: (bytes: ArrayBuffer) => bytes,
}))

import ClaimDocumentViewer from './ClaimDocumentViewer'

describe('ClaimDocumentViewer PDF paint', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot> | null = null

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    renderMock.mockClear()
    getPageMock.mockClear()
    destroyMock.mockClear()
    // jsdom has no 2d canvas — stub so paintPdfPage reaches page.render
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      setTransform: vi.fn(),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root?.unmount())
    container.remove()
    root = null
  })

  it('calls page.render after getDocument resolves', async () => {
    const fetchBlob = vi.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' }))

    await act(async () => {
      root?.render(
        <ClaimDocumentViewer
          open
          onClose={() => {}}
          sources={[
            {
              kind: 'pdf',
              title: 'test.pdf',
              fetchBlob,
            },
          ]}
        />,
      )
    })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(fetchBlob).toHaveBeenCalled()
    expect(getPageMock).toHaveBeenCalled()
    expect(renderMock).toHaveBeenCalled()
  })

  it('clicking + in fit mode increases the displayed zoom percent', async () => {
    const fetchBlob = vi.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' }))

    await act(async () => {
      root?.render(
        <ClaimDocumentViewer
          open
          onClose={() => {}}
          sources={[
            {
              kind: 'pdf',
              title: 'test.pdf',
              fetchBlob,
            },
          ]}
        />,
      )
    })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    const zoomLabel = document.querySelector('.claim-doc-viewer__zoom')
    expect(zoomLabel?.textContent).toBe('100%')

    const plusButton = [...document.querySelectorAll('button')].find((b) => b.textContent === '+')
    expect(plusButton).toBeTruthy()
    await act(async () => {
      plusButton?.click()
    })

    expect(document.querySelector('.claim-doc-viewer__zoom')?.textContent).toBe('125%')
  })
})

describe('ClaimDocumentViewer styles', () => {
  it('does not cap PDF canvas with max-width in claim-doc-viewer CSS', () => {
    const cssDir = path.dirname(fileURLToPath(import.meta.url))
    const css = readFileSync(path.join(cssDir, '../insurance-claim-form.css'), 'utf8')
    const sharedBlock = css.match(
      /\.claim-doc-viewer__image,\s*\n\.claim-doc-viewer__canvas\s*\{[^}]+\}/s,
    )?.[0]
    expect(sharedBlock).toBeTruthy()
    expect(sharedBlock).not.toContain('max-width')
    expect(css).toMatch(/\.claim-doc-viewer__image\s*\{[^}]*max-width:\s*100%/s)
  })
})