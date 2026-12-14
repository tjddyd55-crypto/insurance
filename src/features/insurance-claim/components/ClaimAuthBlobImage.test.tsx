// @vitest-environment jsdom
import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import ClaimAuthBlobImage from './ClaimAuthBlobImage'

it('clears the old image at commit and ignores late downloads after changing accounts', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const create = vi.fn(() => 'blob:test')
  const revoke = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke })
  const host = document.createElement('div')
  const root = createRoot(host)
  let resolve!: (value: Blob) => void
  const slow = () => new Promise<Blob>(done => { resolve = done })
  const seen: boolean[] = []
  function Probe() {
    useLayoutEffect(() => { seen.push(Boolean(host.querySelector('img'))) })
    return null
  }
  try {
    await act(async () => root.render(<ClaimAuthBlobImage token="a" fetchBlob={async () => new Blob()} />))
    expect(host.querySelector('img')).toBeTruthy()
    await act(async () => root.render(<><ClaimAuthBlobImage token="b" fetchBlob={slow} /><Probe /></>))
    expect(seen).toEqual([false])
    expect(revoke).toHaveBeenCalledWith('blob:test')
    await act(async () => root.render(<ClaimAuthBlobImage token="" fetchBlob={slow} />))
    await act(async () => resolve(new Blob()))
    expect(create).toHaveBeenCalledOnce()
    expect(host.querySelector('img')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
