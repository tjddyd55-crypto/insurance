// @vitest-environment jsdom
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
})