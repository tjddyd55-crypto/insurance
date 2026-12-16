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
      effectiveThumb: { fileId: null, status: 'none', url: null, isManual: false, error: null },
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

const confirmMock = vi.hoisted(() => vi.fn(async () => true))

vi.mock('../../components/dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../components/dialog')>()
  return {
    ...actual,
    useConfirmDialog: () => ({
      confirm: confirmMock,
      confirmDialog: null,
    }),
  }
})

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    listMaterialShares: vi.fn(async () => listFixture),
    createMaterialShare: vi.fn(),
    fetchPublicMaterialShare: vi.fn(),
    getMaterialShareDetail: vi.fn(),
    uploadMaterialShareFiles: vi.fn(),
    uploadMaterialShareFileWithProgress: vi.fn(),
    patchMaterialShare: vi.fn(),
    deleteMaterialShare: vi.fn(),
  }
})

vi.mock('../../lib/clipboard', () => ({
  copyTextToClipboard: vi.fn(async () => true),
}))

import * as materialShareApi from './api'

function setNativeInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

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

  it('새 자료 button opens create session and shows registration toast on save', async () => {
    vi.mocked(materialShareApi.createMaterialShare).mockReset()
    vi.mocked(materialShareApi.patchMaterialShare).mockReset()
    vi.mocked(materialShareApi.createMaterialShare).mockResolvedValue({
      ...listFixture.items[0],
      id: 'new-1',
    })
    vi.mocked(materialShareApi.patchMaterialShare).mockResolvedValue({
      id: 'new-1',
      title: '등록 제목',
      description: null,
      isActive: true,
      allowDownload: false,
      viewCount: 0,
      totalBytes: 0,
      coverFileId: null,
      effectiveThumb: { fileId: null, status: 'none', url: null, isManual: false, error: null },
      shareUrl: 'https://example.com/m/new',
      shareToken: 'new',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      files: [],
    })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const newBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '새 자료')
    expect(newBtn).toBeTruthy()
    await act(async () => {
      newBtn?.click()
      await Promise.resolve()
    })

    expect(materialShareApi.createMaterialShare).not.toHaveBeenCalled()
    expect(document.querySelector('header h2')?.textContent).toBe('새 자료')

    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '등록 제목')
    })
    const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '저장')
    await act(async () => {
      saveBtn?.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(materialShareApi.createMaterialShare).toHaveBeenCalled()
    expect(document.querySelector('.material-shares-toast')?.textContent).toBe('자료가 등록되었습니다.')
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
    let viewportMeta = document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null
    if (!viewportMeta) {
      viewportMeta = document.createElement('meta')
      viewportMeta.name = 'viewport'
      document.head.appendChild(viewportMeta)
    }
    viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1')
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    const viewportMeta = document.querySelector('meta[name="viewport"]')
    viewportMeta?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1')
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
    expect(document.querySelector('.material-share-public-page__title')).toBeNull()
    expect(document.querySelector('.material-share-public-footer')).toBeNull()
    expect(document.querySelector('figcaption')).toBeNull()
  })

  it('allows native pinch zoom via viewport meta and restores on unmount', async () => {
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
    const viewportMeta = document.querySelector('meta[name="viewport"]')
    expect(viewportMeta?.getAttribute('content')).toBe('width=device-width, initial-scale=1')
    await act(async () => {
      root.unmount()
    })
    expect(viewportMeta?.getAttribute('content')).toBe('width=device-width, initial-scale=1, maximum-scale=1')
  })

  it('places download link after image content when allowDownload=true', async () => {
    vi.mocked(materialShareApi.fetchPublicMaterialShare).mockResolvedValueOnce({
      ...publicImagePayload,
      allowDownload: true,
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
    const item = document.querySelector('[data-testid="material-share-public-image"]')
    const img = item?.querySelector('img')
    const link = item?.querySelector('[data-testid="material-share-download-link"]')
    expect(link).not.toBeNull()
    expect(img && link).toBeTruthy()
    expect(img!.compareDocumentPosition(link!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  })

  it('html iframe sandbox allows scripts only for platform fit', async () => {
    vi.mocked(materialShareApi.fetchPublicMaterialShare).mockResolvedValueOnce({
      ...publicImagePayload,
      items: [
        {
          id: '10',
          kind: 'image',
          name: 'photo.png',
          viewUrl: '/api/public/material-shares/x/files/10',
          status: 'ready',
          pageCount: null,
        },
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
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts')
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
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        disconnect = vi.fn()
        unobserve = vi.fn()
      },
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

  it('does not render zoom toolbar controls', async () => {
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
    expect(document.querySelector('.material-share-public-pdf-zoom')).toBeNull()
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

  it('disables FileUploader while detail is loading for existing material', async () => {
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
    expect(document.querySelector('[data-testid="material-share-file-uploader"] .file-uploader')?.getAttribute('aria-disabled')).toBe(
      'true',
    )
    expect(document.querySelector('.material-shares-editor-drop')).toBeNull()
  })
})

const detailFixture = {
  id: '99',
  title: '편집 자료',
  description: null,
  isActive: true,
  allowDownload: false,
  viewCount: 0,
  totalBytes: 100,
  coverFileId: null,
  effectiveThumb: { fileId: null, status: 'none' as const, url: null, isManual: false, error: null },
  shareUrl: 'https://example.com/m/t',
  shareToken: 't',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  files: [] as import('./api').MaterialShareOwnerFile[],
}

describe('MaterialShareEditorModal save/upload UX', () => {
  let host: HTMLDivElement
  let root: Root
  const onToast = vi.fn()
  const onClose = vi.fn()
  const onSaved = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    onToast.mockReset()
    onClose.mockReset()
    onSaved.mockReset()
    confirmMock.mockReset()
    confirmMock.mockResolvedValue(true)
    vi.mocked(materialShareApi.createMaterialShare).mockReset()
    vi.mocked(materialShareApi.uploadMaterialShareFileWithProgress).mockReset()
    vi.mocked(materialShareApi.deleteMaterialShare).mockReset()
    vi.mocked(materialShareApi.getMaterialShareDetail).mockResolvedValue(detailFixture)
    vi.mocked(materialShareApi.patchMaterialShare).mockResolvedValue(detailFixture)
    vi.mocked(materialShareApi.createMaterialShare).mockResolvedValue(listFixture.items[0])
    vi.mocked(materialShareApi.uploadMaterialShareFileWithProgress).mockImplementation(
      async (_tok, _id, file, onProgress) => {
        onProgress(50)
        onProgress(100)
        return [
          {
            id: 'f1',
            kind: 'pdf',
            originalName: file.name,
            mimeType: 'application/pdf',
            ext: 'pdf',
            sizeBytes: file.size,
            sortOrder: 0,
            conversionStatus: null,
            conversionError: null,
            pageCount: 1,
            hasThumb: false,
            thumbStatus: 'none' as const,
            thumbError: null,
            ownerPreviewPath: '/x',
          },
        ]
      },
    )
    vi.mocked(materialShareApi.deleteMaterialShare).mockResolvedValue({ ok: true })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  async function renderModal(materialId: string | null) {
    await act(async () => {
      root.render(
        <MaterialShareEditorModal
          open
          materialId={materialId}
          token="tok"
          settings={listFixture.settings}
          usageUsedBytes={0}
          onClose={onClose}
          onSaved={onSaved}
          onToast={onToast}
        />,
      )
    })
    if (materialId) {
      await act(async () => {
        await Promise.resolve()
      })
    }
  }

  it('uses FileUploader wrapper', async () => {
    await renderModal(null)
    expect(document.querySelector('[data-testid="material-share-file-uploader"] .file-uploader')).not.toBeNull()
  })

  it('does not count completed upload queue rows toward per-material file limit', async () => {
    const existingFile: import('./api').MaterialShareOwnerFile = {
      id: 'existing',
      kind: 'pdf',
      originalName: 'first.pdf',
      mimeType: 'application/pdf',
      ext: 'pdf',
      sizeBytes: 100,
      sortOrder: 0,
      conversionStatus: null,
      conversionError: null,
      pageCount: 1,
      hasThumb: false,
      thumbStatus: 'none',
      thumbError: null,
      ownerPreviewPath: '/x',
    }
    vi.mocked(materialShareApi.getMaterialShareDetail).mockResolvedValue({
      ...detailFixture,
      files: [existingFile],
    })
    const limitSettings = { ...listFixture.settings, maxFilesPerMaterial: 2 }
    await act(async () => {
      root.render(
        <MaterialShareEditorModal
          open
          materialId="99"
          token="tok"
          settings={limitSettings}
          usageUsedBytes={100}
          onClose={onClose}
          onSaved={onSaved}
          onToast={onToast}
        />,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
    const file = new File(['second'], 'second.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onToast).not.toHaveBeenCalledWith(
      expect.stringMatching(/자료당 최대 2개 파일까지/),
    )
    expect(materialShareApi.uploadMaterialShareFileWithProgress).toHaveBeenCalled()
  })

  it('does not double-count usage against quota after parent refreshes usageUsedBytes', async () => {
    const limitSettings = { ...listFixture.settings, perUserQuotaBytes: 200 }
    await act(async () => {
      root.render(
        <MaterialShareEditorModal
          open
          materialId="99"
          token="tok"
          settings={limitSettings}
          usageUsedBytes={160}
          onClose={onClose}
          onSaved={onSaved}
          onToast={onToast}
        />,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
    const fit = new File(['1234567890'], 'fit.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [fit] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onToast).not.toHaveBeenCalledWith(expect.stringMatching(/저장 용량 한도/))
    expect(materialShareApi.uploadMaterialShareFileWithProgress).toHaveBeenCalled()
  })

  it('shows upload progress row states and blocks double upload', async () => {
    await renderModal(null)
    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '업로드 테스트')
    })
    const file = new File(['x'], 'a.pdf', { type: 'application/pdf' })
    let resolveUpload!: () => void
    const uploadGate = new Promise<void>((r) => {
      resolveUpload = r
    })
    vi.mocked(materialShareApi.uploadMaterialShareFileWithProgress).mockImplementationOnce(
      (_tok, _id, f, onProgress) =>
        new Promise((resolve) => {
          onProgress(40)
          void uploadGate.then(() => {
            resolve([
              {
                id: 'f1',
                kind: 'pdf',
                originalName: f.name,
                mimeType: 'application/pdf',
                ext: 'pdf',
                sizeBytes: f.size,
                sortOrder: 0,
                conversionStatus: null,
                conversionError: null,
                pageCount: 1,
                hasThumb: false,
                thumbStatus: 'none' as const,
                thumbError: null,
                ownerPreviewPath: '/x',
              },
            ])
          })
        }),
    )
    const uploader = document.querySelector('.file-uploader') as HTMLElement
    const input = uploader.querySelector('input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      await Promise.resolve()
    })
    const row = document.querySelector('[data-testid^="material-share-upload-row-"]')
    expect(row?.getAttribute('data-state')).toBe('uploading')
    expect(document.querySelector('.file-uploader')?.getAttribute('aria-disabled')).toBe('true')
    await act(async () => {
      resolveUpload()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onToast).toHaveBeenCalledWith('파일이 추가되었습니다.')
  })

  it('auto-creates on first upload when title is set', async () => {
    await renderModal(null)
    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '신규')
    })
    const file = new File(['x'], 'b.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(materialShareApi.createMaterialShare).toHaveBeenCalled()
    expect(materialShareApi.uploadMaterialShareFileWithProgress).toHaveBeenCalled()
  })

  it('requires title before first upload', async () => {
    await renderModal(null)
    const file = new File(['x'], 'b.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onToast).toHaveBeenCalledWith('제목을 먼저 입력해 주세요.')
    expect(materialShareApi.createMaterialShare).not.toHaveBeenCalled()
  })

  it('deletes orphan draft on cancel after auto-create upload', async () => {
    await renderModal(null)
    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '임시')
    })
    const file = new File(['x'], 'b.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    for (let i = 0; i < 15; i += 1) {
      await act(async () => {
        await Promise.resolve()
      })
      if (!document.querySelector('[data-testid^="material-share-upload-row-"][data-state="uploading"]')) {
        break
      }
    }
    expect(materialShareApi.createMaterialShare).toHaveBeenCalled()
    const cancelBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '취소')
    await act(async () => {
      cancelBtn?.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(confirmMock).toHaveBeenCalled()
    expect(materialShareApi.deleteMaterialShare).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  function editorHeaderText(): string {
    return document.querySelector('header h2')?.textContent ?? ''
  }

  it('keeps 새 자료 header for create session after auto-create upload and parent materialId update', async () => {
    await renderModal(null)
    expect(editorHeaderText()).toBe('새 자료')
    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '신규 업로드')
    })
    const file = new File(['x'], 'b.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(materialShareApi.createMaterialShare).toHaveBeenCalled()
    await act(async () => {
      root.render(
        <MaterialShareEditorModal
          open
          materialId="1"
          token="tok"
          settings={listFixture.settings}
          usageUsedBytes={0}
          onClose={onClose}
          onSaved={onSaved}
          onToast={onToast}
        />,
      )
      await Promise.resolve()
    })
    expect(editorHeaderText()).toBe('새 자료')
  })

  it('create flow save after auto-create upload shows registration toast and closes', async () => {
    await renderModal(null)
    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '등록 제목')
    })
    const file = new File(['x'], 'b.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.file-uploader input[type="file"]') as HTMLInputElement
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    onToast.mockClear()
    onClose.mockClear()
    const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '저장')
    await act(async () => {
      saveBtn?.click()
      await Promise.resolve()
    })
    expect(onToast).toHaveBeenCalledWith('자료가 등록되었습니다.')
    expect(onClose).toHaveBeenCalled()
  })

  it('create flow save toast and close', async () => {
    await renderModal(null)
    const titleInput = document.querySelector('input') as HTMLInputElement
    await act(async () => {
      setNativeInputValue(titleInput, '등록 제목')
    })
    const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '저장')
    await act(async () => {
      saveBtn?.click()
      await Promise.resolve()
    })
    expect(onToast).toHaveBeenCalledWith('자료가 등록되었습니다.')
    expect(onClose).toHaveBeenCalled()
  })

  it('edit flow shows edit header, save toast, and close', async () => {
    await renderModal('99')
    expect(editorHeaderText()).toBe('자료 편집')
    onToast.mockClear()
    const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '저장')
    await act(async () => {
      saveBtn?.click()
      await Promise.resolve()
    })
    expect(onToast).toHaveBeenCalledWith('저장되었습니다.')
    expect(onClose).toHaveBeenCalled()
  })

  it('save failure keeps modal open with alert', async () => {
    vi.mocked(materialShareApi.patchMaterialShare).mockRejectedValueOnce(new Error('서버 오류'))
    await renderModal('99')
    const saveBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === '저장')
    await act(async () => {
      saveBtn?.click()
      await Promise.resolve()
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('서버 오류')
  })

  it('shows conversion note for pending office file', async () => {
    vi.mocked(materialShareApi.getMaterialShareDetail).mockResolvedValueOnce({
      ...detailFixture,
      files: [
        {
          id: 'o1',
          kind: 'office',
          originalName: 'deck.pptx',
          mimeType: 'application/vnd.ms-powerpoint',
          ext: 'pptx',
          sizeBytes: 1000,
          sortOrder: 0,
          conversionStatus: 'processing',
          conversionError: null,
          pageCount: null,
          hasThumb: false,
          thumbStatus: 'none' as const,
          thumbError: null,
          ownerPreviewPath: '/x',
        },
      ],
    })
    await renderModal('99')
    expect(document.querySelector('[data-testid="material-share-conversion-note"]')?.textContent).toMatch(
      /변환 중인 파일/,
    )
  })
})

describe('MaterialSharePublicPage solo html', () => {
  let host: HTMLDivElement
  let root: Root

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

  it('renders fullscreen iframe without chrome for single html share', async () => {
    vi.mocked(materialShareApi.fetchPublicMaterialShare).mockResolvedValueOnce({
      title: '숨김 제목',
      description: 'd',
      allowDownload: false,
      ogImageUrl: '/og',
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
    expect(document.querySelector('[data-testid="material-share-public-solo-html"]')).not.toBeNull()
    expect(document.querySelector('.material-share-public-page__title')).toBeNull()
    expect(document.querySelector('.material-share-public-footer')).toBeNull()
    const viewportMeta = document.querySelector('meta[name="viewport"]')
    expect(viewportMeta?.getAttribute('content')).toBe('width=device-width, initial-scale=1')
  })
})

describe('material share list thumb UI', () => {
  it('renders generating state from effectiveThumb', async () => {
    const { MaterialSharesListBody } = await import('./pages/material-shares/MaterialSharesListBody')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const state = {
      ...listFixture,
      items: [
        {
          ...listFixture.items[0],
          effectiveThumb: {
            fileId: '9',
            status: 'generating' as const,
            url: null,
            isManual: false,
            error: null,
          },
        },
      ],
      loading: false,
      error: '',
      editorOpen: false,
      editingId: null,
      toast: '',
      conversionNoteMaterialIds: new Set<string>(),
      featureEnabled: true,
      usage: listFixture.usage,
      settings: listFixture.settings,
      refresh: async () => {},
      refreshSilent: async () => {},
      openCreate: () => {},
      openEdit: () => {},
      closeEditor: () => {},
      onEditorSaved: async () => {},
      setMaterialConversionPending: () => {},
      toggleActive: async () => {},
      toggleDownload: async () => {},
      remove: async () => false,
      showToast: () => {},
    }
    await act(async () => {
      root.render(
        <MaterialSharesListBody
          state={state}
          token="t"
          settings={listFixture.settings}
          platformClass="material-shares-page--pc"
          onCopyUrl={() => {}}
          onPreview={() => {}}
          onDelete={async () => {}}
          confirmDialog={null}
        />,
      )
    })
    expect(document.querySelector('[data-testid="material-share-card-thumb-generating"]')?.textContent).toContain(
      '생성 중',
    )
    root.unmount()
    container.remove()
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