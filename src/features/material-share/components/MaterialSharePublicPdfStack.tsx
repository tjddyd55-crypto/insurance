import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { getDocument, type PDFDocumentProxy, type PDFDocumentLoadingTask } from 'pdfjs-dist'

import FormButton from '../../../components/form/FormButton'
import { resolveAbsoluteApiUrl } from '../../../lib/apiClient'
import { getPdfJsCmapAndStandardFontUrls } from '../../../lib/pdfjs/pdfDocumentInitParams'
import { setupPdfWorker } from '../../../lib/pdfjs/setupWorker'
import {
  pinchScaleFromDistances,
  pointerDistance,
} from '../../insurance-claim/utils/claimDocumentViewerMath'
import { copyPdfBytesForPdfJs } from '../../pdf-engine/lib/pdfArrayBuffer'

setupPdfWorker()

type Props = {
  pdfUrl: string
  title: string
}

const MIN_ZOOM = 1
const MAX_ZOOM = 3

function clampMaterialShareZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale))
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
  const [zoom, setZoom] = useState(1)
  const [error, setError] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map())
  const renderTasksRef = useRef<Set<{ cancel: () => void }>>(new Set())
  const pinchRef = useRef<{ d0: number; baseZoom: number } | null>(null)
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>())

  useEffect(() => {
    let cancelled = false
    let loadingTask: PDFDocumentLoadingTask | null = null
    let activeDoc: PDFDocumentProxy | null = null

    setDoc(null)
    setError('')

    const cancelRenderTasks = () => {
      for (const task of renderTasksRef.current) {
        try {
          task.cancel()
        } catch {
          /* ignore */
        }
      }
      renderTasksRef.current.clear()
    }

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
      cancelRenderTasks()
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
      const task = page.render({ canvasContext: ctx, viewport, canvas })
      renderTasksRef.current.add(task)
      try {
        await task.promise
      } catch {
        /* cancelled render */
      } finally {
        renderTasksRef.current.delete(task)
      }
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

  const syncPinchFromActivePointers = useCallback(() => {
    const map = activePointersRef.current
    if (map.size !== 2 || !pinchRef.current) return
    const pts = [...map.values()]
    const d = pointerDistance(pts[0].x, pts[0].y, pts[1].x, pts[1].y)
    const next = pinchScaleFromDistances(pinchRef.current.d0, d, pinchRef.current.baseZoom)
    setZoom(clampMaterialShareZoom(next))
  }, [])

  const handlePointerDown = (e: ReactPointerEvent) => {
    const map = activePointersRef.current
    map.set(e.pointerId, { x: e.clientX, y: e.clientY })
    e.currentTarget.setPointerCapture(e.pointerId)
    if (map.size === 2) {
      const pts = [...map.values()]
      const d0 = pointerDistance(pts[0].x, pts[0].y, pts[1].x, pts[1].y)
      pinchRef.current = { d0, baseZoom: zoom }
    }
  }

  const handlePointerMove = (e: ReactPointerEvent) => {
    const map = activePointersRef.current
    if (!map.has(e.pointerId)) return
    map.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (map.size === 2) syncPinchFromActivePointers()
  }

  const handlePointerUp = (e: ReactPointerEvent) => {
    activePointersRef.current.delete(e.pointerId)
    if (activePointersRef.current.size < 2) pinchRef.current = null
  }

  if (error) {
    return <p className="material-share-public-status">{error}</p>
  }
  if (!doc) {
    return <p className="material-share-public-status">문서를 불러오는 중…</p>
  }

  return (
    <div
      ref={containerRef}
      className="material-share-public-pdf-stack"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div className="material-share-public-pdf-zoom">
        <FormButton
          variant="secondary"
          size="sm"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => setZoom((z) => clampMaterialShareZoom(Math.round((z - 0.25) * 100) / 100))}
        >
          −
        </FormButton>
        <span className="text-sm self-center">{Math.round(zoom * 100)}%</span>
        <FormButton
          variant="secondary"
          size="sm"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => setZoom((z) => clampMaterialShareZoom(Math.round((z + 0.25) * 100) / 100))}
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