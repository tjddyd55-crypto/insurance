// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignaturePad } from './SignaturePad'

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

})