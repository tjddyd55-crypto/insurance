/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pdfDestroyMocks = vi.hoisted(() => ({
  destroyDoc: vi.fn(),
  destroyTask: vi.fn(),
  getDocument: vi.fn(),
}))

vi.mock('../../lib/pdfjs/setupWorker', () => ({
  setupPdfWorker: vi.fn(),
}))

vi.mock('pdfjs-dist', () => ({
  getDocument: pdfDestroyMocks.getDocument,
  GlobalWorkerOptions: { workerSrc: '' },
  version: '0.0.0',
}))

import { MaterialShareEditorModal } from './components/MaterialShareEditorModal'
import { MaterialSharePublicPdfStack } from './components/MaterialSharePublicPdfStack'
import MaterialSharePublicPage from './pages/MaterialSharePublicPage'
import MaterialSharesPage from './pages/MaterialSharesPage'
import { buildMaterialSharePublicPageUrl } from './materialShare.utils'
import type { MaterialShareListResponse, PublicMaterialSharePayload } from './api'

const listFixture: MaterialShareListResponse = {
  items: [
    {
      id: '1',
      title: '테스트 자료',
      description: null,
      isActive: true,
      allowDownload: false,
      viewCount: 3,
      fileCount: 1,
      totalBytes: 1024,
      coverThumbUrl: null,
      shareUrl: 'https://example.com/m/abc',
      shareToken: 'abc',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    },
  ],
  usage: { usedBytes: 1024, quotaBytes: 500000000, materialCount: 1, maxMaterials: 100 },
  settings: {
    enabled: true,
    maxFileBytes: 30000000,
    maxFilesPerMaterial: 20,
    maxMaterialsPerUser: 100,
    allowedTypes: ['image', 'pdf', 'office', 'html'],
    perUserQuotaBytes: 500000000,
  },
  featureEnabled: true,
}

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ token: 'test-token' }) }))

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    listMaterialShares: vi.fn(async () => listFixture),
    createMaterialShare: vi.fn(),
    fetchPublicMaterialShare: vi.fn(),
    getMaterialShareDetail: vi.fn(),
    uploadMaterialShareFiles: vi.fn(),
  }
})

vi.mock('../../lib/clipboard', () => ({
  copyTextToClipboard: vi.fn(async () => true),
}))

import * as materialShareApi from './api'

describe('material share utils', () => {
  it('buildMaterialSharePublicPageUrl uses /m/<token>', () => {
    vi.stubGlobal('location', { origin: 'https://crm.example.com' })
    expect(buildMaterialSharePublicPageUrl('tok99')).toBe('https://crm.example.com/m/tok99')
  })
})

describe('MaterialSharesPage', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/material-shares']}>
          <Routes>
            <Route path="/material-shares" element={<MaterialSharesPage />} />
          </Routes>
        </MemoryRouter>,
      )
    })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('renders list and privacy short notice', () => {
    expect(document.querySelector('[data-testid="material-shares-list"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="material-share-privacy-short"]')?.textContent).toMatch(
      /로그인 없이/,
    )
    expect(document.body.textContent).toMatch(/테스트 자료/)
  })
})

describe('MaterialSharePublicPage', () => {
  let host: HTMLDivElement
  let root: Root

  const publicImagePayload: PublicMaterialSharePayload = {
    title: '공개 제목',
    description: '설명',
    allowDownload: false,
    ogImageUrl: '/api/public/material-shares/x/og.jpg',
    items: [
      {
        id: '10',
        kind: 'image',
        name: 'photo.png',
        viewUrl: '/api/public/material-shares/x/files/10',
        status: 'ready',
        pageCount: null,
      },
    ],
  }

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('renders image item and hides download when allowDownload=false', async () => {
    vi.mocked(materialShareApi.fetchPublicMaterialShare).mockResolvedValueOnce(publicImagePayload)
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/m/x']}>
          <Routes>
            <Route path="/m/:token" element={<MaterialSharePublicPage />} />
          </Routes>
        </MemoryRouter>,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.querySelector('[data-testid="material-share-public-image"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="material-share-download-link"]')).toBeNull()
  })

  it('iframe uses sandbox without allow-*', async () => {
    vi.mocked(materialShareApi.fetchPublicMaterialShare).mockResolvedValueOnce({
      ...publicImagePayload,
      items: [
        {
          id: '11',
          kind: 'html',
          name: 'page.html',
          viewUrl: '/api/public/material-shares/x/html/11',
          status: 'ready',
          pageCount: null,
        },
      ],
    })
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/m/x']}>
          <Routes>
            <Route path="/m/:token" element={<MaterialSharePublicPage />} />
          </Routes>
        </MemoryRouter>,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
    const iframe = document.querySelector('[data-testid="material-share-public-html"] iframe')
    expect(iframe?.getAttribute('sandbox')).toBe('')
    expect(iframe?.getAttribute('src')).toMatch(/html\/11/)
  })

  it('public viewer source avoids innerHTML injection', () => {
    const filePath = path.join(
      process.cwd(),
      'src/features/material-share/pages/MaterialSharePublicPage.tsx',
    )
    const source = readFileSync(filePath, 'utf8')
    expect(source).not.toMatch(/dangerouslySetInnerHTML/)
    expect(source).not.toMatch(/\.innerHTML\s*=/)
  })

  it('shows pending office message', async () => {
    vi.mocked(materialShareApi.fetchPublicMaterialShare).mockResolvedValueOnce({
      ...publicImagePayload,
      items: [
        {
          id: '12',
          kind: 'office',
          name: 'deck.pptx',
          viewUrl: '/api/public/material-shares/x/files/12',
          status: 'pending',
          pageCount: null,
        },
      ],
    })
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/m/x']}>
          <Routes>
            <Route path="/m/:token" element={<MaterialSharePublicPage />} />
          </Routes>
        </MemoryRouter>,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.querySelector('[data-testid="material-share-office-pending"]')?.textContent).toMatch(
      /변환하고 있습니다/,
    )
  })
})

describe('MaterialSharePublicPdfStack', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn(), unobserve: vi.fn() })),
    )
    pdfDestroyMocks.destroyDoc.mockReset()
    pdfDestroyMocks.destroyTask.mockReset()
    pdfDestroyMocks.getDocument.mockImplementation(() => ({
      promise: Promise.resolve({
        numPages: 1,
        getPage: async () => ({
          getViewport: () => ({ width: 100, height: 100 }),
          render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
        }),
        destroy: pdfDestroyMocks.destroyDoc,
      }),
      destroy: pdfDestroyMocks.destroyTask,
    }))
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('fetches pdf bytes on main thread and passes data to getDocument', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    } as Response)
    await act(async () => {
      root.render(<MaterialSharePublicPdfStack pdfUrl="/api/public/material-shares/x/files/1" title="t" />)
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/backend\/public\/material-shares\/x\/files\/1$/),
      { credentials: 'omit' },
    )
    expect(pdfDestroyMocks.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.any(Uint8Array),
        cMapPacked: true,
      }),
    )
    fetchSpy.mockRestore()
  })

  it('destroys pdf document on unmount', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    } as Response)
    await act(async () => {
      root.render(<MaterialSharePublicPdfStack pdfUrl="/api/public/material-shares/x/files/1" title="t" />)
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      root.unmount()
    })
    expect(pdfDestroyMocks.destroyTask).toHaveBeenCalled()
    expect(pdfDestroyMocks.destroyDoc).toHaveBeenCalled()
  })
})

describe('MaterialShareEditorModal upload gate', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    vi.mocked(materialShareApi.getMaterialShareDetail).mockImplementation(
      () =>
        new Promise(() => {
          /* never resolves — loading state */
        }),
    )
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('disables file add while detail is loading for new material id', async () => {
    await act(async () => {
      root.render(
        <MaterialShareEditorModal
          open
          materialId="99"
          token="tok"
          settings={listFixture.settings}
          usageUsedBytes={0}
          onClose={() => {}}
          onSaved={() => {}}
          onToast={() => {}}
        />,
      )
    })
    const fileBtn = [...document.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('불러오는 중'),
    )
    expect(fileBtn).toBeTruthy()
    expect(fileBtn?.hasAttribute('disabled')).toBe(true)
  })
})

describe('MaterialSharesPage copy url', () => {
  it('builds /m/<token> when copying from list handler', async () => {
    const { copyTextToClipboard } = await import('../../lib/clipboard')
    const { buildMaterialSharePublicPageUrl: buildUrl } = await import('./materialShare.utils')
    const url = buildUrl('tok99')
    expect(url).toContain('/m/tok99')
    await copyTextToClipboard(url)
    expect(copyTextToClipboard).toHaveBeenCalledWith(url)
  })
})