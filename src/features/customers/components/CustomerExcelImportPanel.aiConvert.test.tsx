// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

import { CustomerExcelImportPanel } from './CustomerExcelImportPanel'
import { CustomerExcelAiConvertPreviewModal } from './CustomerExcelAiConvertPreviewModal'

vi.mock('../../../lib/clipboard', () => ({
  copyTextToClipboard: vi.fn(async () => true),
}))

const convertMock = vi.fn()
const prepareMock = vi.fn()
const downloadMock = vi.fn()

vi.mock('../utils/customerExcelAiConvertApi', () => ({
  convertCustomerExcelWithAiPollingApi: (...args: unknown[]) => convertMock(...args),
  customerExcelAiConvertBase64ToFile: (fileName: string, b64: string) =>
    new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], fileName, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  downloadCustomerExcelAiConvertFile: (...args: unknown[]) => downloadMock(...args),
}))

vi.mock('../utils/customerExcelUpload', async () => {
  const actual = await vi.importActual<typeof import('../utils/customerExcelUpload')>(
    '../utils/customerExcelUpload',
  )
  return {
    ...actual,
    downloadCustomerUploadSampleXlsx: vi.fn(),
    prepareCustomerExcelImport: (...args: unknown[]) => prepareMock(...args),
  }
})

let root: ReturnType<typeof createRoot> | undefined
let host: HTMLDivElement | undefined

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount())
  }
  host?.remove()
  vi.clearAllMocks()
})

async function mountPanel() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root?.render(<CustomerExcelImportPanel token="tok" onUploadsFinished={() => undefined} />)
  })
  return host
}

describe('CustomerExcelImportPanel — AI 자동 정리', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders AI 업로드 button', () => {
    const html = renderToStaticMarkup(
      <CustomerExcelImportPanel token="t" onUploadsFinished={() => undefined} />,
    )
    expect(html).toContain('AI 업로드')
    expect(html).toContain('샘플 다운로드')
    expect(html).not.toContain('GPT 활용법')
    expect(html.match(/<button\b/g)).toHaveLength(2)
  })

  it('calls convert polling API on file pick, shows batch progress, then opens preview on success', async () => {
    const convertSuccess = {
      fileName: 'legacy_AI정리.xlsx',
      fileBase64: btoa('x'),
      summary: {
        mode: 'tabular' as const,
        sheetName: '고객목록',
        totalSourceRows: 1,
        convertedRows: 1,
        skippedRows: 0,
        mappedColumns: [],
        unmappedColumns: [],
        warnings: [],
      },
      previewRows: [{ importKey: 'C001', name: '홍길동', phone: '010-1234-5678' }],
    }
    let resolveConvert!: (value: typeof convertSuccess) => void
    const convertDeferred = new Promise<typeof convertSuccess>((resolve) => {
      resolveConvert = resolve
    })
    convertMock.mockImplementation((_token, _file, options) => {
      options?.onProgress?.({
        jobId: 'job-1',
        status: 'running',
        totalBatches: 3,
        completedBatches: 1,
        convertedRows: 0,
      })
      return convertDeferred
    })

    const container = await mountPanel()
    const input = container.querySelector('input[type="file"].customers-excel-import-panel__file-input')
    expect(input).toBeTruthy()

    const file = new File(['x'], 'legacy.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true })
      input?.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(convertMock).toHaveBeenCalledWith(
      'tok',
      file,
      expect.objectContaining({ onProgress: expect.any(Function), signal: expect.any(AbortSignal) }),
    )
    expect(container.textContent).toContain('AI 변환 중...')
    expect(container.textContent).toContain('1/3 구간 처리 중')

    await act(async () => {
      resolveConvert(convertSuccess)
      await convertDeferred
    })

    expect(document.body.textContent).toContain('AI 변환 결과 확인')
  })

  it('shows error message when convert API fails', async () => {
    convertMock.mockRejectedValue(new Error('변환 실패 테스트'))
    const container = await mountPanel()
    const inputs = container.querySelectorAll('input[type="file"]')
    const aiInput = inputs[inputs.length - 1]
    const file = new File(['x'], 'legacy.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    await act(async () => {
      Object.defineProperty(aiInput, 'files', { value: [file], configurable: true })
      aiInput.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })

    expect(container.textContent).toContain('변환 실패 테스트')
  })

  it('CustomerExcelAiConvertPreviewModal renders summary and actions', () => {
    const html = renderToStaticMarkup(
      <CustomerExcelAiConvertPreviewModal
        open
        variant="pc"
        usePortal={false}
        busy={false}
        onClose={() => undefined}
        onConfirmUpload={() => undefined}
        result={{
          fileName: 'test_AI정리.xlsx',
          fileBase64: btoa('x'),
          summary: {
            mode: 'tabular',
            sheetName: 'Sheet1',
            totalSourceRows: 10,
            convertedRows: 9,
            skippedRows: 1,
            mappedColumns: [{ source: '이름', target: 'name', targetLabel: '이름' }],
            unmappedColumns: ['비고'],
            warnings: ['주의 문구'],
          },
          previewRows: [{ importKey: 'C001', name: '홍길동', phone: '010-1234-5678' }],
        }}
      />,
    )
    expect(html).toContain('변환 결과 9행')
    expect(html).toContain('등록 전 검토')
    expect(html).toContain('변환된 엑셀 다운로드')
    expect(html).toContain('변환 참고사항 1건 보기')
    expect(html).toContain('주의 문구')
    expect(html).toContain('중복 및 필수값 확인 전')
  })
})

describe('customerExcelAiConvertApi integration contract', () => {
  it('prepareCustomerExcelImport receives converted File after 등록 전 검토 flow', async () => {
    prepareMock.mockResolvedValue({
      payloads: [{ name: 'A' }],
      importBundles: [],
      relatedSheets: { cars: [], specialDates: [], customFields: [], fireLocations: [] },
      excludedRows: [],
      stats: {
        totalSheetRows: 1,
        skippedInvalidSsnCount: 0,
        skippedOtherCount: 0,
        mergedAbsorbedRowCount: 0,
        duplicateMergeGroupCount: 0,
        uploadReadyCount: 1,
        relatedCarRows: 0,
        relatedSpecialDateRows: 0,
        relatedCustomFieldRows: 0,
        relatedFireRows: 0,
      },
    })
    const container = await mountPanel()
    convertMock.mockResolvedValue({
      fileName: 'legacy_AI정리.xlsx',
      fileBase64: btoa('x'),
      summary: {
        mode: 'tabular',
        sheetName: '고객목록',
        totalSourceRows: 1,
        convertedRows: 1,
        skippedRows: 0,
        mappedColumns: [],
        unmappedColumns: [],
        warnings: [],
      },
      previewRows: [{ importKey: 'C001', name: 'A', phone: '010-1234-5678' }],
    })

    const inputs = container.querySelectorAll('input[type="file"]')
    const aiInput = inputs[inputs.length - 1]
    const file = new File(['x'], 'legacy.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    await act(async () => {
      Object.defineProperty(aiInput, 'files', { value: [file], configurable: true })
      aiInput.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 50))
    })

    const uploadBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('등록 전 검토'),
    )
    expect(uploadBtn).toBeTruthy()

    await act(async () => {
      uploadBtn?.click()
      await new Promise((r) => setTimeout(r, 50))
    })

    expect(prepareMock).toHaveBeenCalled()
    const passedFile = prepareMock.mock.calls[0][0] as File
    expect(passedFile.name).toBe('legacy_AI정리.xlsx')
    expect(document.body.textContent).toContain('업로드 전 확인')
  })

  it('download triggers downloadCustomerExcelAiConvertFile with filename', async () => {
    const container = await mountPanel()
    convertMock.mockResolvedValue({
      fileName: 'legacy_AI정리.xlsx',
      fileBase64: btoa('payload'),
      summary: {
        mode: 'tabular',
        sheetName: '고객목록',
        totalSourceRows: 1,
        convertedRows: 1,
        skippedRows: 0,
        mappedColumns: [],
        unmappedColumns: [],
        warnings: [],
      },
      previewRows: [],
    })

    const inputs = container.querySelectorAll('input[type="file"]')
    const aiInput = inputs[inputs.length - 1]
    await act(async () => {
      Object.defineProperty(aiInput, 'files', {
        value: [new File(['x'], 'legacy.xlsx')],
        configurable: true,
      })
      aiInput.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })

    const downloadBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('변환된 엑셀 다운로드'),
    )
    await act(async () => {
      downloadBtn?.click()
    })
    expect(downloadMock).toHaveBeenCalledWith('legacy_AI정리.xlsx', expect.any(String))
  })
})
