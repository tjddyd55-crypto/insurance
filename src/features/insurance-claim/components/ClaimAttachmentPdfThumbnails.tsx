import { useEffect, useRef, useState } from 'react'
import { getDocument } from 'pdfjs-dist'
import { setupPdfWorker } from '../../../lib/pdfjs/setupWorker'
import { getPdfJsCmapAndStandardFontUrls } from '../../../lib/pdfjs/pdfDocumentInitParams'
import { copyPdfBytesForPdfJs } from '../../pdf-engine/lib/pdfArrayBuffer'

setupPdfWorker()

type Props = {
  blob: Blob
  rotation?: number
  maxWidth?: number
}

function PdfPageThumb({ pdfBytes, pageNo, rotation, width }: { pdfBytes: ArrayBuffer; pageNo: number; rotation: number; width: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true)
      },
      { rootMargin: '120px' },
    )
    io.observe(host)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const canvas = canvasRef.current
    if (!canvas) return
    void (async () => {
      const doc = await getDocument({
        data: copyPdfBytesForPdfJs(pdfBytes),
        ...getPdfJsCmapAndStandardFontUrls(),
      }).promise
      if (cancelled) {
        void doc.destroy()
        return
      }
      const page = await doc.getPage(pageNo)
      const viewport = page.getViewport({ scale: 1, rotation })
      const scale = width / viewport.width
      const scaled = page.getViewport({ scale, rotation })
      canvas.width = Math.floor(scaled.width)
      canvas.height = Math.floor(scaled.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      await page.render({ canvas, canvasContext: ctx, viewport: scaled }).promise
      void doc.destroy()
    })().catch(() => {})
    return () => {
      cancelled = true
    }
  }, [visible, pdfBytes, pageNo, rotation, width])

  return (
    <div ref={hostRef} className="claim-attach-pdf-thumb">
      <canvas ref={canvasRef} />
      <span className="claim-attach-pdf-thumb__page">{pageNo}</span>
    </div>
  )
}

export default function ClaimAttachmentPdfThumbnails({ blob, rotation = 0, maxWidth = 360 }: Props) {
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null)
  const [pageCount, setPageCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    void blob.arrayBuffer().then((buf) => {
      if (cancelled) return
      setBytes(buf)
      void getDocument({
        data: copyPdfBytesForPdfJs(buf),
        ...getPdfJsCmapAndStandardFontUrls(),
      })
        .promise.then((doc) => {
          if (!cancelled) setPageCount(doc.numPages)
          void doc.destroy()
        })
        .catch(() => {
          if (!cancelled) setPageCount(0)
        })
    })
    return () => {
      cancelled = true
    }
  }, [blob])

  if (!bytes || pageCount === 0) {
    return <div className="claim-attach-pdf-thumb claim-attach-pdf-thumb--loading">PDF</div>
  }

  return (
    <div
      className="claim-attach-pdf-thumbnails"
      style={{ transform: rotation ? `rotate(${rotation}deg)` : undefined }}
    >
      {Array.from({ length: pageCount }, (_, i) => (
        <PdfPageThumb key={i + 1} pdfBytes={bytes} pageNo={i + 1} rotation={rotation} width={maxWidth} />
      ))}
    </div>
  )
}