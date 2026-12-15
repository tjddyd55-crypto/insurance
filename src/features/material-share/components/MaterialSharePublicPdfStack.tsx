import { useCallback, useEffect, useRef, useState } from 'react'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist'

import FormButton from '../../../components/form/FormButton'
import { getPdfJsCmapAndStandardFontUrls } from '../../../lib/pdfjs/pdfDocumentInitParams'
import { setupPdfWorker } from '../../../lib/pdfjs/setupWorker'
import { resolveApiUrl } from '../../../lib/apiClient'

setupPdfWorker()

type Props = {
  pdfUrl: string
  title: string
}

const MIN_ZOOM = 1
const MAX_ZOOM = 3

export function MaterialSharePublicPdfStack({ pdfUrl, title }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [zoom, setZoom] = useState(1)
  const [error, setError] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map())

  useEffect(() => {
    let cancelled = false
    const absolute = pdfUrl.startsWith('http') ? pdfUrl : resolveApiUrl(pdfUrl)
    void (async () => {
      try {
        const task = getDocument({
          url: absolute,
          ...getPdfJsCmapAndStandardFontUrls(),
          withCredentials: false,
        })
        const pdf = await task.promise
        if (!cancelled) setDoc(pdf)
      } catch {
        if (!cancelled) setError('PDF를 불러오지 못했습니다.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [pdfUrl])

  const renderPage = useCallback(
    async (pageNum: number) => {
      if (!doc || !containerRef.current) return
      const canvas = canvasRefs.current.get(pageNum)
      if (!canvas) return
      const page = await doc.getPage(pageNum)
      const containerWidth = containerRef.current.clientWidth || 320
      const baseViewport = page.getViewport({ scale: 1 })
      const scale =
        (containerWidth / baseViewport.width) * zoom * Math.min(window.devicePixelRatio || 1, 2)
      const viewport = page.getViewport({ scale })
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.width = '100%'
      canvas.style.height = 'auto'
      await page.render({ canvasContext: ctx, viewport, canvas }).promise
    },
    [doc, zoom],
  )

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
  }, [doc, renderPage, zoom])

  useEffect(() => {
    if (!doc) return
    for (let i = 1; i <= doc.numPages; i += 1) {
      const el = canvasRefs.current.get(i)
      if (el && el.getBoundingClientRect().height > 0) {
        void renderPage(i)
      }
    }
  }, [doc, zoom, renderPage])

  if (error) {
    return <p className="material-share-public-status">{error}</p>
  }
  if (!doc) {
    return <p className="material-share-public-status">문서를 불러오는 중…</p>
  }

  return (
    <div ref={containerRef}>
      <div className="material-share-public-pdf-zoom">
        <FormButton
          variant="secondary"
          size="sm"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - 0.25) * 100) / 100))}
        >
          −
        </FormButton>
        <span className="text-sm self-center">{Math.round(zoom * 100)}%</span>
        <FormButton
          variant="secondary"
          size="sm"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + 0.25) * 100) / 100))}
        >
          +
        </FormButton>
      </div>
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