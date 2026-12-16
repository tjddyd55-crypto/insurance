import { useCallback, useEffect, useRef, useState } from 'react'
import { getDocument, type PDFDocumentProxy, type PDFDocumentLoadingTask } from 'pdfjs-dist'

import { resolveAbsoluteApiUrl } from '../../../lib/apiClient'
import { getPdfJsCmapAndStandardFontUrls } from '../../../lib/pdfjs/pdfDocumentInitParams'
import { setupPdfWorker } from '../../../lib/pdfjs/setupWorker'
import { copyPdfBytesForPdfJs } from '../../pdf-engine/lib/pdfArrayBuffer'
import { createMaterialSharePublicPdfRenderQueue } from '../lib/materialSharePublicPdfRenderQueue'

setupPdfWorker()

type Props = {
  pdfUrl: string
  title: string
}

export async function fetchMaterialSharePdfBytes(pdfUrl: string): Promise<Uint8Array> {
  const fetchUrl = pdfUrl.startsWith('http') ? pdfUrl : resolveAbsoluteApiUrl(pdfUrl)
  const response = await fetch(fetchUrl, { credentials: 'omit' })
  if (!response.ok) {
    throw new Error(`PDF fetch failed: HTTP ${response.status}`)
  }
  return copyPdfBytesForPdfJs(await response.arrayBuffer())
}

export function MaterialSharePublicPdfStack({ pdfUrl, title }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map())
  const renderQueueRef = useRef(createMaterialSharePublicPdfRenderQueue())

  useEffect(() => {
    let cancelled = false
    let loadingTask: PDFDocumentLoadingTask | null = null
    let activeDoc: PDFDocumentProxy | null = null

    setDoc(null)
    setError('')

    renderQueueRef.current.cancelAll()

    void (async () => {
      try {
        const bytes = await fetchMaterialSharePdfBytes(pdfUrl)
        if (cancelled) return
        loadingTask = getDocument({
          data: bytes,
          ...getPdfJsCmapAndStandardFontUrls(),
          cMapPacked: true,
        })
        const pdf = await loadingTask.promise
        if (cancelled) {
          void pdf.destroy()
          void loadingTask.destroy()
          return
        }
        activeDoc = pdf
        setDoc(pdf)
        setError('')
      } catch (err) {
        console.warn('[material-share] pdf load failed', err)
        if (!cancelled) setError('PDF를 불러오지 못했습니다.')
      }
    })()

    return () => {
      cancelled = true
      renderQueueRef.current.cancelAll()
      if (activeDoc) {
        void activeDoc.destroy()
        activeDoc = null
      }
      if (loadingTask) {
        void loadingTask.destroy()
        loadingTask = null
      }
    }
  }, [pdfUrl])

  const renderPage = useCallback(
    (pageNum: number) => {
      void renderQueueRef.current.enqueue(pageNum, async (isCurrent) => {
        if (!isCurrent() || !doc || !containerRef.current) return null
        const canvas = canvasRefs.current.get(pageNum)
        if (!canvas) return null
        const page = await doc.getPage(pageNum)
        if (!isCurrent() || !containerRef.current) return null
        const containerWidth = containerRef.current.clientWidth || 320
        const baseViewport = page.getViewport({ scale: 1 })
        const scale =
          (containerWidth / baseViewport.width) * Math.min(window.devicePixelRatio || 1, 2)
        const viewport = page.getViewport({ scale })
        const ctx = canvas.getContext('2d')
        if (!ctx || !isCurrent()) return null
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        canvas.style.width = '100%'
        canvas.style.height = 'auto'
        return page.render({ canvasContext: ctx, viewport, canvas })
      })
    },
    [doc],
  )

  const renderVisiblePages = useCallback(() => {
    if (!doc) return
    for (let i = 1; i <= doc.numPages; i += 1) {
      const el = canvasRefs.current.get(i)
      if (el && el.getBoundingClientRect().height > 0) {
        void renderPage(i)
      }
    }
  }, [doc, renderPage])

  useEffect(() => {
    if (!doc) return
    const count = doc.numPages
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const num = Number((entry.target as HTMLElement).dataset.page)
          if (Number.isFinite(num)) void renderPage(num)
        }
      },
      { rootMargin: '200px 0px' },
    )
    for (let i = 1; i <= count; i += 1) {
      const el = canvasRefs.current.get(i)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [doc, renderPage])

  useEffect(() => {
    if (!doc || !containerRef.current) return
    renderPage(1)
    renderVisiblePages()
    const ro = new ResizeObserver(() => {
      renderVisiblePages()
    })
    ro.observe(containerRef.current)
    const onOrientation = () => {
      renderVisiblePages()
    }
    window.addEventListener('orientationchange', onOrientation)
    return () => {
      ro.disconnect()
      window.removeEventListener('orientationchange', onOrientation)
    }
  }, [doc, renderPage, renderVisiblePages])

  if (error) {
    return <p className="material-share-public-status">{error}</p>
  }
  if (!doc) {
    return <p className="material-share-public-status">문서를 불러오는 중…</p>
  }

  return (
    <div ref={containerRef} className="material-share-public-pdf-stack">
      {Array.from({ length: doc.numPages }, (_, i) => {
        const pageNum = i + 1
        return (
          <canvas
            key={pageNum}
            ref={(el) => {
              if (el) canvasRefs.current.set(pageNum, el)
              else canvasRefs.current.delete(pageNum)
            }}
            data-page={pageNum}
            className="material-share-public-pdf-page"
            aria-label={`${title} ${pageNum}페이지`}
          />
        )
      })}
    </div>
  )
}