import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import { FormButton } from '../../../components/form'
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock'
import { getPdfJsCmapAndStandardFontUrls } from '../../../lib/pdfjs/pdfDocumentInitParams'
import { setupPdfWorker } from '../../../lib/pdfjs/setupWorker'
import { copyPdfBytesForPdfJs } from '../../pdf-engine/lib/pdfArrayBuffer'
import { isPdfJsRenderingCancelled } from '../../pdf-engine/lib/pdfErrors'
import {
  capCanvasDimension,
  clampViewerZoom,
  computeFitScale,
  pinchScaleFromDistances,
  pointerDistance,
} from '../utils/claimDocumentViewerMath'

setupPdfWorker()

export type ClaimDocumentViewerSource = {
  kind: 'image' | 'pdf'
  title: string
  fetchBlob: () => Promise<Blob>
}

type Props = {
  open: boolean
  onClose: () => void
  sources: ClaimDocumentViewerSource[]
  initialIndex?: number
  initialPage?: number
}

type PdfJsPage = Awaited<ReturnType<PDFDocumentProxy['getPage']>>
type PdfPageRenderTask = ReturnType<PdfJsPage['render']>

export default function ClaimDocumentViewer({
  open,
  onClose,
  sources,
  initialIndex = 0,
  initialPage = 1,
}: Props) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const objectUrlsRef = useRef<string[]>([])
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null)
  const renderTaskRef = useRef<PdfPageRenderTask | null>(null)
  const basePageRef = useRef<{ w: number; h: number } | null>(null)
  const pinchRef = useRef<{ d0: number; baseZoom: number } | null>(null)
  const panRef = useRef<{ active: boolean; x: number; y: number; panX: number; panY: number } | null>(null)
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>())
  const renderGenRef = useRef(0)

  const [index, setIndex] = useState(initialIndex)
  const [pageNo, setPageNo] = useState(initialPage)
  const [numPages, setNumPages] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [fitMode, setFitMode] = useState<'fit' | 'manual'>('fit')
  const [manualZoom, setManualZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [hostTick, setHostTick] = useState(0)
  const [pdfDocVersion, setPdfDocVersion] = useState(0)
  const [paintedZoom, setPaintedZoom] = useState<number | null>(null)

  const source = sources[index] ?? null

  const revokeUrls = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url)
    }
    objectUrlsRef.current = []
  }, [])

  const cleanupPdf = useCallback(() => {
    renderTaskRef.current?.cancel()
    renderTaskRef.current = null
    void pdfDocRef.current?.destroy()
    pdfDocRef.current = null
    basePageRef.current = null
    setPdfDocVersion(0)
    setPaintedZoom(null)
  }, [])

  const effectiveZoom = useCallback(() => {
    const base = basePageRef.current
    if (!base) return clampViewerZoom(manualZoom)
    if (fitMode === 'fit') {
      const host = stageRef.current?.clientWidth ?? 0
      return computeFitScale(base.w, host)
    }
    return clampViewerZoom(manualZoom)
  }, [fitMode, manualZoom, hostTick])

  const fitScale = useCallback(() => {
    const base = basePageRef.current
    if (!base) return 1
    const host = stageRef.current?.clientWidth ?? 0
    return computeFitScale(base.w, host)
  }, [hostTick])

  const applyManualZoomStep = useCallback(
    (delta: number) => {
      const next = clampViewerZoom(effectiveZoom() + delta)
      setFitMode('manual')
      setManualZoom(next)
    },
    [effectiveZoom],
  )

  const paintPdfPage = useCallback(async () => {
    const doc = pdfDocRef.current
    const canvas = canvasRef.current
    if (!doc || !canvas || !open) return
    const gen = ++renderGenRef.current
    renderTaskRef.current?.cancel()
    try {
      const page = await doc.getPage(pageNo)
      if (gen !== renderGenRef.current) return
      const viewport = page.getViewport({ scale: 1, rotation })
      basePageRef.current = { w: viewport.width, h: viewport.height }
      const zoom = effectiveZoom()
      const { cssSize: cssW, dpr } = capCanvasDimension(viewport.width * zoom, window.devicePixelRatio || 1)
      canvas.width = Math.floor(cssW * dpr)
      canvas.height = Math.floor((viewport.height / viewport.width) * cssW * dpr)
      canvas.style.width = `${cssW}px`
      canvas.style.height = `${(viewport.height / viewport.width) * cssW}px`
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      const renderViewport = page.getViewport({ scale: zoom * dpr, rotation })
      const task = page.render({
        canvas,
        canvasContext: ctx,
        viewport: renderViewport,
      })
      renderTaskRef.current = task
      await task.promise
      if (gen === renderGenRef.current) {
        setPaintedZoom(zoom)
      }
    } catch (e) {
      if (!isPdfJsRenderingCancelled(e)) {
        setError('PDF 페이지를 표시하지 못했습니다.')
      }
    }
  }, [effectiveZoom, open, pageNo, rotation])

  useBodyScrollLock(open, { lockDocumentElement: true })

  useLayoutEffect(() => {
    if (!open) return
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setHostTick((t) => t + 1))
    ro.observe(el)
    return () => ro.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return
    setIndex(initialIndex)
    setPageNo(initialPage)
    setRotation(0)
    setFitMode('fit')
    setManualZoom(1)
    setPan({ x: 0, y: 0 })
    setError('')
    setPaintedZoom(null)
  }, [open, initialIndex, initialPage])

  useEffect(() => {
    if (!open || !source) return
    let cancelled = false
    setLoading(true)
    setError('')
    revokeUrls()
    cleanupPdf()
    setImageUrl(null)
    void (async () => {
      try {
        const blob = await source.fetchBlob()
        if (cancelled) return
        if (source.kind === 'image') {
          const url = URL.createObjectURL(blob)
          objectUrlsRef.current.push(url)
          setImageUrl(url)
          setNumPages(1)
          setPageNo(1)
        } else {
          const bytes = await blob.arrayBuffer()
          const doc = await getDocument({
            data: copyPdfBytesForPdfJs(bytes),
            ...getPdfJsCmapAndStandardFontUrls(),
          }).promise
          if (cancelled) {
            void doc.destroy()
            return
          }
          pdfDocRef.current = doc
          setPdfDocVersion((v) => v + 1)
          setNumPages(doc.numPages)
          setPageNo(Math.min(Math.max(1, initialPage), doc.numPages))
        }
      } catch {
        if (!cancelled) setError('문서를 불러오지 못했습니다.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, source, initialPage, revokeUrls, cleanupPdf])

  useEffect(() => {
    if (!open || source?.kind !== 'pdf') return
    void paintPdfPage()
  }, [open, source?.kind, pageNo, rotation, fitMode, manualZoom, hostTick, pdfDocVersion, paintPdfPage])

  useEffect(() => {
    if (!open) {
      revokeUrls()
      cleanupPdf()
      setImageUrl(null)
    }
  }, [open, revokeUrls, cleanupPdf])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
      if (source?.kind === 'pdf') {
        if (e.key === 'ArrowLeft') setPageNo((p) => Math.max(1, p - 1))
        if (e.key === 'ArrowRight') setPageNo((p) => Math.min(numPages, p + 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, numPages, source?.kind])

  const zoomPercent = Math.round((paintedZoom ?? effectiveZoom()) * 100)

  const handleWheel = (e: ReactWheelEvent) => {
    if (source?.kind !== 'pdf' && !imageUrl) return
    e.preventDefault()
    const delta = e.deltaY > 0 ? -0.15 : 0.15
    applyManualZoomStep(delta)
  }

  const syncPinchFromActivePointers = useCallback(() => {
    const map = activePointersRef.current
    if (map.size !== 2 || !pinchRef.current) return
    const pts = [...map.values()]
    const d = pointerDistance(pts[0].x, pts[0].y, pts[1].x, pts[1].y)
    const next = pinchScaleFromDistances(pinchRef.current.d0, d, pinchRef.current.baseZoom)
    setFitMode('manual')
    setManualZoom(next)
  }, [])

  const handlePointerDown = (e: ReactPointerEvent) => {
    const map = activePointersRef.current
    map.set(e.pointerId, { x: e.clientX, y: e.clientY })
    e.currentTarget.setPointerCapture(e.pointerId)

    if (map.size === 2) {
      const pts = [...map.values()]
      const d0 = pointerDistance(pts[0].x, pts[0].y, pts[1].x, pts[1].y)
      pinchRef.current = { d0, baseZoom: effectiveZoom() }
      panRef.current = null
      return
    }

    if (map.size === 1 && effectiveZoom() > fitScale() + 0.01) {
      panRef.current = { active: true, x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
    }
  }

  const handlePointerMove = (e: ReactPointerEvent) => {
    const map = activePointersRef.current
    if (!map.has(e.pointerId)) return
    map.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (map.size === 2) {
      syncPinchFromActivePointers()
      return
    }

    if (panRef.current?.active && map.size === 1) {
      const dx = e.clientX - panRef.current.x
      const dy = e.clientY - panRef.current.y
      setPan({ x: panRef.current.panX + dx, y: panRef.current.panY + dy })
    }
  }

  const handlePointerUp = (e: ReactPointerEvent) => {
    activePointersRef.current.delete(e.pointerId)
    if (activePointersRef.current.size < 2) {
      pinchRef.current = null
    }
    if (activePointersRef.current.size === 0) {
      panRef.current = null
    }
  }

  const handleDoubleTap = () => {
    if (fitMode === 'fit' && manualZoom <= 1.05) {
      setFitMode('manual')
      setManualZoom(2)
    } else {
      setFitMode('fit')
      setManualZoom(1)
      setPan({ x: 0, y: 0 })
    }
  }

  const toggleFullscreen = () => {
    const root = stageRef.current?.closest('.claim-doc-viewer')
    if (!root) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void root.requestFullscreen?.()
    }
  }

  if (!open) return null

  return (
    <div className="claim-doc-viewer" role="dialog" aria-modal="true" aria-label="문서 보기">
      <header className="claim-doc-viewer__header">
        <div className="claim-doc-viewer__title-wrap">
          <strong>{source?.title ?? '문서'}</strong>
          {source?.kind === 'pdf' ? (
            <span className="claim-doc-viewer__page">
              {pageNo} / {numPages}
            </span>
          ) : null}
        </div>
        <div className="claim-doc-viewer__tools">
          <FormButton
            htmlType="button"
            variant="secondary"
            onClick={() => {
              setFitMode('fit')
              setPan({ x: 0, y: 0 })
            }}
          >
            화면 맞춤
          </FormButton>
          <FormButton htmlType="button" variant="secondary" onClick={() => applyManualZoomStep(-0.25)}>
            −
          </FormButton>
          <span className="claim-doc-viewer__zoom">{zoomPercent}%</span>
          <FormButton htmlType="button" variant="secondary" onClick={() => applyManualZoomStep(0.25)}>
            +
          </FormButton>
          <FormButton htmlType="button" variant="secondary" onClick={() => setRotation((r) => (r + 90) % 360)}>
            회전
          </FormButton>
          {source?.kind === 'pdf' ? (
            <>
              <FormButton htmlType="button" variant="secondary" disabled={pageNo <= 1} onClick={() => setPageNo((p) => p - 1)}>
                이전
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={pageNo >= numPages}
                onClick={() => setPageNo((p) => p + 1)}
              >
                다음
              </FormButton>
            </>
          ) : null}
          <FormButton htmlType="button" variant="secondary" onClick={toggleFullscreen}>
            전체 화면
          </FormButton>
          <FormButton htmlType="button" variant="secondary" onClick={onClose}>
            닫기
          </FormButton>
        </div>
      </header>
      {sources.length > 1 ? (
        <div className="claim-doc-viewer__tabs" role="tablist" aria-label="문서 선택">
          {sources.map((item, i) => (
            <button
              key={`${i}-${item.title}`}
              type="button"
              role="tab"
              aria-selected={i === index}
              className={`claim-doc-viewer__tab${i === index ? ' is-active' : ''}`}
              onClick={() => {
                if (i === index) return
                setIndex(i)
                setPageNo(1)
                setRotation(0)
                setFitMode('fit')
                setPan({ x: 0, y: 0 })
                setError('')
              }}
            >
              {item.title}
            </button>
          ))}
        </div>
      ) : null}
      <div
        ref={stageRef}
        className="claim-doc-viewer__stage"
        style={{ touchAction: 'none' }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleTap}
      >
        {loading ? <p className="claim-doc-viewer__loading">불러오는 중…</p> : null}
        {error ? <p className="claim-doc-viewer__error">{error}</p> : null}
        {!loading && imageUrl ? (
          <img
            src={imageUrl}
            alt=""
            className="claim-doc-viewer__image"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scale(${effectiveZoom()})`,
            }}
          />
        ) : null}
        {!loading && source?.kind === 'pdf' ? (
          <canvas
            ref={canvasRef}
            className="claim-doc-viewer__canvas"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          />
        ) : null}
      </div>
    </div>
  )
}

export { pointerDistance, pinchScaleFromDistances }