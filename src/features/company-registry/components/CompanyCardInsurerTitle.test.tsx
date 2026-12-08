// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CompanyCardInsurerTitle } from './CompanyCardInsurerTitle'

describe('CompanyCardInsurerTitle', () => {
  it('logoPath가 없으면 텍스트만 렌더한다', () => {
    const html = renderToStaticMarkup(<CompanyCardInsurerTitle companyName="삼성생명" />)
    expect(html).toContain('삼성생명')
    expect(html).toContain('company-card__title-inner--text-only')
    expect(html).not.toContain('company-card__title-logo')
  })

  it('logoPath가 있으면 프리로드 전까지는 텍스트만 렌더한다', () => {
    const html = renderToStaticMarkup(
      <CompanyCardInsurerTitle companyName="삼성생명" logoPath="/assets/logo.png" />,
    )
    expect(html).toContain('삼성생명')
    expect(html).toContain('company-card__title-inner--text-only')
    expect(html).not.toContain('company-card__title-logo')
  })
})

describe('CompanyCardInsurerTitle — 로고 프리로드', () => {
  let host: HTMLDivElement | undefined
  let root: ReturnType<typeof createRoot> | undefined
  const OriginalImage = globalThis.Image

  afterEach(async () => {
    if (root) {
      await act(async () => root?.unmount())
    }
    host?.remove()
    globalThis.Image = OriginalImage
    vi.restoreAllMocks()
  })

  async function mount(logoPath: string) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () => {
      root?.render(<CompanyCardInsurerTitle companyName="AIA생명" logoPath={logoPath} />)
    })
    return host
  }

  it('이미지 로드 실패 시 로고 박스를 표시하지 않는다', async () => {
    globalThis.Image = class MockImage {
      naturalWidth = 0
      naturalHeight = 0
      complete = false
      private listeners = new Map<string, Set<() => void>>()
      addEventListener(type: string, listener: () => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set())
        this.listeners.get(type)!.add(listener)
      }
      removeEventListener(type: string, listener: () => void) {
        this.listeners.get(type)?.delete(listener)
      }
      set src(_value: string) {
        queueMicrotask(() => {
          for (const fn of this.listeners.get('error') ?? []) fn()
        })
      }
    } as unknown as typeof Image

    const el = await mount('/assets/insurers/aia_life.png')
    await act(async () => {
      await Promise.resolve()
    })

    expect(el.textContent).toContain('AIA생명')
    expect(el.querySelector('.company-card__title-logo')).toBeNull()
    expect(el.querySelector('.company-card__title-inner--text-only')).not.toBeNull()
  })

  it('이미지 로드 성공 시 로고 박스를 표시한다', async () => {
    globalThis.Image = class MockImage {
      naturalWidth = 64
      naturalHeight = 64
      complete = true
      private listeners = new Map<string, Set<() => void>>()
      addEventListener(type: string, listener: () => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set())
        this.listeners.get(type)!.add(listener)
      }
      removeEventListener(type: string, listener: () => void) {
        this.listeners.get(type)?.delete(listener)
      }
      set src(_value: string) {
        queueMicrotask(() => {
          for (const fn of this.listeners.get('load') ?? []) fn()
        })
      }
    } as unknown as typeof Image

    const el = await mount('/assets/insurers/ok.png')
    await act(async () => {
      await Promise.resolve()
    })

    expect(el.querySelector('.company-card__title-logo')).not.toBeNull()
    expect(el.querySelector('.company-card__title-inner--with-logo')).not.toBeNull()
  })
})