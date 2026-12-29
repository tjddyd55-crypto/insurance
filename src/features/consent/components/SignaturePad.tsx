import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react'
import { exportSignatureCanvasToPngBlob } from '../utils/signaturePng'

type Point = { x: number; y: number }

export interface SignaturePadHandle {
  clear: () => void
  isEmpty: () => boolean
  exportPng: () => Promise<Blob>
  /** 캔버스를 지우지 않고 저장 완료(clean) 상태로 전환한다. 리사이즈 시 스냅샷을 다시 그린다. */
  markSaved: () => void
}

interface SignaturePadProps {
  className?: string
  onDirtyChange?: (isDirty: boolean) => void
  /** 저장된 서명 미리보기(URL). 사용자가 새로 그리기 전까지 dirty 로 취급하지 않는다. */
  restoredImageUrl?: string | null
}

export const SignaturePad = forwardRef<SignaturePadHandle, SignaturePadProps>(function SignaturePad(
  { className, onDirtyChange, restoredImageUrl },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const pointerIdRef = useRef<number | null>(null)
  const prevPointRef = useRef<Point | null>(null)
  const onDirtyChangeRef = useRef<SignaturePadProps['onDirtyChange']>(onDirtyChange)
  const isDirtyRef = useRef(false)
  const hasContentRef = useRef(false)
  const savedSnapshotRef = useRef<string | null>(null)
  const restoredImageUrlRef = useRef<string | null | undefined>(restoredImageUrl)
  const [, setIsDirty] = useState(false)

  useEffect(() => {
    restoredImageUrlRef.current = restoredImageUrl
  }, [restoredImageUrl])

  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange
  }, [onDirtyChange])

  const markDirty = useCallback(() => {
    hasContentRef.current = true
    isDirtyRef.current = true
    setIsDirty((prev) => {
      if (!prev) {
        onDirtyChangeRef.current?.(true)
      }
      return true
    })
  }, [])

  const applyBlankCanvas = useCallback((canvas: HTMLCanvasElement, cssW: number, cssH: number) => {
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.floor(cssW * dpr))
    canvas.height = Math.max(1, Math.floor(cssH * dpr))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return null
    }
    const computed = getComputedStyle(document.documentElement)
    const rawInk = computed.getPropertyValue('--consent-signature-ink').trim()
    const strokeInk = rawInk && !rawInk.toLowerCase().startsWith('var(') ? rawInk : '#111111'
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, cssW, cssH)
    ctx.strokeStyle = strokeInk
    ctx.lineWidth = 3.5
    ctx.globalAlpha = 1
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    return { ctx, dpr, strokeInk }
  }, [])

  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const cssW = Math.max(1, rect.width)
    const cssH = Math.max(1, rect.height)
    applyBlankCanvas(canvas, cssW, cssH)
    drawingRef.current = false
    pointerIdRef.current = null
    prevPointRef.current = null
    hasContentRef.current = false
    isDirtyRef.current = false
    savedSnapshotRef.current = null
    setIsDirty(false)
    onDirtyChangeRef.current?.(false)
  }, [applyBlankCanvas])

  const markSaved = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !hasContentRef.current) {
      return
    }
    try {
      savedSnapshotRef.current = canvas.toDataURL('image/png')
    } catch {
      savedSnapshotRef.current = null
    }
    isDirtyRef.current = false
    setIsDirty(false)
    onDirtyChangeRef.current?.(false)
  }, [])

  const resizeCanvasPreservingStroke = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const cssW = Math.max(1, rect.width)
    const cssH = Math.max(1, rect.height)
    const wasDirty = isDirtyRef.current
    let backup: string | null = null
    if (wasDirty) {
      try {
        backup = canvas.toDataURL('image/png')
      } catch {
        backup = null
      }
    } else if (savedSnapshotRef.current) {
      backup = savedSnapshotRef.current
    }
    const drawKit = applyBlankCanvas(canvas, cssW, cssH)
    drawingRef.current = false
    pointerIdRef.current = null
    prevPointRef.current = null
    if (!drawKit || !backup) {
      hasContentRef.current = false
      isDirtyRef.current = false
      setIsDirty(false)
      onDirtyChangeRef.current?.(false)
      return
    }
    const { ctx, dpr, strokeInk } = drawKit
    const img = new Image()
    img.onload = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.scale(dpr, dpr)
      ctx.drawImage(img, 0, 0, cssW, cssH)
      ctx.strokeStyle = strokeInk
      ctx.lineWidth = 3.5
      ctx.globalAlpha = 1
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      hasContentRef.current = true
      isDirtyRef.current = wasDirty
      setIsDirty(wasDirty)
      onDirtyChangeRef.current?.(wasDirty)
    }
    img.onerror = () => {
      hasContentRef.current = false
      isDirtyRef.current = false
      setIsDirty(false)
      onDirtyChangeRef.current?.(false)
    }
    img.src = backup
  }, [applyBlankCanvas])

  const paintRestoredImage = useCallback(
    (url: string) => {
      const canvas = canvasRef.current
      if (!canvas || !url) {
        return
      }
      const rect = canvas.getBoundingClientRect()
      const cssW = Math.max(1, rect.width)
      const cssH = Math.max(1, rect.height)
      const drawKit = applyBlankCanvas(canvas, cssW, cssH)
      if (!drawKit) {
        return
      }
      const { ctx, dpr, strokeInk } = drawKit
      const img = new Image()
      img.onload = () => {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.scale(dpr, dpr)
        ctx.drawImage(img, 0, 0, cssW, cssH)
        ctx.strokeStyle = strokeInk
        ctx.lineWidth = 3.5
        ctx.globalAlpha = 1
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        hasContentRef.current = true
        isDirtyRef.current = false
        setIsDirty(false)
        onDirtyChangeRef.current?.(false)
      }
      img.onerror = () => {
        hasContentRef.current = false
        isDirtyRef.current = false
        setIsDirty(false)
        onDirtyChangeRef.current?.(false)
      }
      img.src = url
    },
    [applyBlankCanvas],
  )

  const toLocalPoint = useCallback((event: Pick<MouseEvent, 'clientX' | 'clientY'>): Point => {
    const canvas = canvasRef.current
    if (!canvas) {
      return { x: 0, y: 0 }
    }
    const rect = canvas.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
  }, [])

  const drawLineSegment = useCallback((from: Point, to: Point) => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) {
      return
    }
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
  }, [])

  const stopDrawing = useCallback(() => {
    drawingRef.current = false
    pointerIdRef.current = null
    prevPointRef.current = null
  }, [])

  const startDraw = useCallback(
    (point: Point) => {
      drawingRef.current = true
      prevPointRef.current = point
      markDirty()
    },
    [markDirty],
  )

  const moveDraw = useCallback(
    (point: Point) => {
      if (!drawingRef.current) {
        return
      }
      const prev = prevPointRef.current
      if (prev) {
        drawLineSegment(prev, point)
      }
      prevPointRef.current = point
    },
    [drawLineSegment],
  )

  useEffect(() => {
    const t = window.requestAnimationFrame(() => {
      setupCanvas()
      if (restoredImageUrl) {
        paintRestoredImage(restoredImageUrl)
      }
    })
    const onResize = () => {
      window.requestAnimationFrame(() => {
        const url = restoredImageUrlRef.current
        if (url && !isDirtyRef.current) {
          paintRestoredImage(url)
          return
        }
        resizeCanvasPreservingStroke()
      })
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.cancelAnimationFrame(t)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
    // restoredImageUrl 은 아래 전용 effect — 마운트 시에만 초기값을 쓴다(늦게 도착해도 dirty면 덮지 않음).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [setupCanvas, resizeCanvasPreservingStroke, paintRestoredImage])

  useEffect(() => {
    if (isDirtyRef.current) {
      return
    }
    if (!restoredImageUrl) {
      if (savedSnapshotRef.current) {
        return
      }
      const t = window.requestAnimationFrame(() => setupCanvas())
      return () => window.cancelAnimationFrame(t)
    }
    const t = window.requestAnimationFrame(() => paintRestoredImage(restoredImageUrl))
    return () => window.cancelAnimationFrame(t)
  }, [restoredImageUrl, paintRestoredImage, setupCanvas])

  useImperativeHandle(
    ref,
    () => ({
      clear: setupCanvas,
      markSaved,
      isEmpty: () => !hasContentRef.current,
      exportPng: async () => {
        const canvas = canvasRef.current
        if (!canvas) {
          throw new Error('서명 캔버스를 찾을 수 없습니다.')
        }
        if (!hasContentRef.current) {
          throw new Error('빈 서명은 저장할 수 없습니다.')
        }
        return exportSignatureCanvasToPngBlob(canvas)
      },
    }),
    [markSaved, setupCanvas],
  )

  return (
    <canvas
      ref={canvasRef}
      className={className}
      onPointerDown={(event) => {
        event.preventDefault()
        const canvas = canvasRef.current
        if (!canvas) {
          return
        }
        if (typeof canvas.setPointerCapture === 'function') {
          try {
            canvas.setPointerCapture(event.pointerId)
          } catch {
            // 일부 WebView/Electron 환경은 pointer capture를 거부한다.
            // capture 실패와 무관하게 그리기는 계속 진행한다.
          }
        }
        pointerIdRef.current = event.pointerId
        startDraw(toLocalPoint(event))
      }}
      onPointerMove={(event) => {
        if (!drawingRef.current || pointerIdRef.current !== event.pointerId) {
          return
        }
        event.preventDefault()
        moveDraw(toLocalPoint(event))
      }}
      onPointerUp={(event) => {
        if (pointerIdRef.current !== event.pointerId) {
          return
        }
        event.preventDefault()
        stopDrawing()
      }}
      onPointerCancel={stopDrawing}
      onPointerLeave={(event) => {
        if (!drawingRef.current || pointerIdRef.current !== event.pointerId) {
          return
        }
        event.preventDefault()
        stopDrawing()
      }}
      onMouseDown={(event: ReactMouseEvent<HTMLCanvasElement>) => {
        if (window.PointerEvent) {
          return
        }
        event.preventDefault()
        startDraw(toLocalPoint(event.nativeEvent))
      }}
      onMouseMove={(event: ReactMouseEvent<HTMLCanvasElement>) => {
        if (window.PointerEvent) {
          return
        }
        event.preventDefault()
        moveDraw(toLocalPoint(event.nativeEvent))
      }}
      onMouseUp={() => {
        if (window.PointerEvent) {
          return
        }
        stopDrawing()
      }}
      onMouseLeave={() => {
        if (window.PointerEvent) {
          return
        }
        stopDrawing()
      }}
      onTouchStart={(event: ReactTouchEvent<HTMLCanvasElement>) => {
        if (window.PointerEvent) {
          return
        }
        event.preventDefault()
        const touch = event.touches[0]
        if (!touch) {
          return
        }
        startDraw(toLocalPoint(touch))
      }}
      onTouchMove={(event: ReactTouchEvent<HTMLCanvasElement>) => {
        if (window.PointerEvent) {
          return
        }
        event.preventDefault()
        const touch = event.touches[0]
        if (!touch) {
          return
        }
        moveDraw(toLocalPoint(touch))
      }}
      onTouchEnd={() => {
        if (window.PointerEvent) {
          return
        }
        stopDrawing()
      }}
      style={{ touchAction: 'none' }}
    />
  )
})
