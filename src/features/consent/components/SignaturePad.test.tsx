// @vitest-environment jsdom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignaturePad, type SignaturePadHandle } from './SignaturePad'

async function flushPaintFrames() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve())
      })
    })
  })
}

describe('SignaturePad restored image', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
      scale: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      lineCap: 'round',
      lineJoin: 'round',
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 300,
      height: 120,
      top: 0,
      left: 0,
      right: 300,
      bottom: 120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('restoredImageUrl 을 그리면 dirty 로 취급하지 않는다', async () => {
    const onDirtyChange = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
  const blobUrl = 'blob:mock-signature'

    await act(async () => {
      root.render(
        <SignaturePad className="test-pad" restoredImageUrl={blobUrl} onDirtyChange={onDirtyChange} />,
      )
    })

    const OriginalImage = globalThis.Image
    class MockImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    // @ts-expect-error test mock
    globalThis.Image = MockImage

    await act(async () => {
      await Promise.resolve()
    })

    expect(onDirtyChange).not.toHaveBeenCalledWith(true)

    globalThis.Image = OriginalImage
    act(() => root.unmount())
  })

  it('늦게 도착한 restoredImageUrl 도 리사이즈 후 유지한다', async () => {
    const onDirtyChange = vi.fn()
    const padRef = createRef<SignaturePadHandle>()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const OriginalImage = globalThis.Image
    class MockImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    // @ts-expect-error test mock
    globalThis.Image = MockImage

    await act(async () => {
      root.render(<SignaturePad ref={padRef} className="test-pad" onDirtyChange={onDirtyChange} restoredImageUrl={null} />)
    })
    const blobUrl = 'blob:late-restore'
    await act(async () => {
      root.render(
        <SignaturePad ref={padRef} className="test-pad" onDirtyChange={onDirtyChange} restoredImageUrl={blobUrl} />,
      )
    })
    await flushPaintFrames()
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    await flushPaintFrames()
    expect(onDirtyChange).not.toHaveBeenCalledWith(true)
    expect(padRef.current?.isEmpty()).toBe(false)

    globalThis.Image = OriginalImage
    act(() => root.unmount())
  })

  it('markSaved 후 dirty 가 해제되고 리사이즈해도 dirty 로 보고하지 않는다', async () => {
    const onDirtyChange = vi.fn()
    const padRef = createRef<SignaturePadHandle>()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const toDataUrlSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,mock')

    const OriginalImage = globalThis.Image
    class MockImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    // @ts-expect-error test mock
    globalThis.Image = MockImage

    await act(async () => {
      root.render(<SignaturePad ref={padRef} className="test-pad" onDirtyChange={onDirtyChange} />)
    })
    await flushPaintFrames()

    const canvas = container.querySelector('canvas')!
    await act(async () => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', { pointerId: 1, clientX: 10, clientY: 10, bubbles: true }),
      )
      canvas.dispatchEvent(
        new PointerEvent('pointerup', { pointerId: 1, clientX: 10, clientY: 10, bubbles: true }),
      )
    })
    expect(onDirtyChange).toHaveBeenCalledWith(true)
    onDirtyChange.mockClear()

    await act(async () => {
      padRef.current?.markSaved()
    })
    expect(onDirtyChange).toHaveBeenCalledWith(false)
    onDirtyChange.mockClear()

    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    await flushPaintFrames()
    expect(onDirtyChange).not.toHaveBeenCalledWith(true)
    expect(padRef.current?.isEmpty()).toBe(false)

    toDataUrlSpy.mockRestore()
    globalThis.Image = OriginalImage
    act(() => root.unmount())
  })

  it('clear 하면 markSaved 스냅샷도 비운다', async () => {
    const padRef = createRef<SignaturePadHandle>()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,mock')

    await act(async () => {
      root.render(<SignaturePad ref={padRef} className="test-pad" />)
    })
    await flushPaintFrames()

    const canvas = container.querySelector('canvas')!
    await act(async () => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', { pointerId: 1, clientX: 10, clientY: 10, bubbles: true }),
      )
      canvas.dispatchEvent(
        new PointerEvent('pointerup', { pointerId: 1, clientX: 10, clientY: 10, bubbles: true }),
      )
    })
    await act(async () => {
      padRef.current?.markSaved()
    })
    await act(async () => {
      padRef.current?.clear()
    })
    expect(padRef.current?.isEmpty()).toBe(true)

    act(() => root.unmount())
  })

  it('restoredImageUrl 이 사라지면 사용자가 그리지 않았을 때 캔버스를 비운다', async () => {
    const padRef = createRef<SignaturePadHandle>()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    const OriginalImage = globalThis.Image
    class MockImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    // @ts-expect-error test mock
    globalThis.Image = MockImage

    await act(async () => {
      root.render(<SignaturePad ref={padRef} className="test-pad" restoredImageUrl="blob:a" />)
    })
    await flushPaintFrames()
    expect(padRef.current?.isEmpty()).toBe(false)
    await act(async () => {
      root.render(<SignaturePad ref={padRef} className="test-pad" restoredImageUrl={null} />)
    })
    await flushPaintFrames()
    expect(padRef.current?.isEmpty()).toBe(true)
    globalThis.Image = OriginalImage
    act(() => root.unmount())
  })
})