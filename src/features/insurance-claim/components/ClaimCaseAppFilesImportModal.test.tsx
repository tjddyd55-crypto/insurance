// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ClaimCaseAppFilesImportModal from './ClaimCaseAppFilesImportModal'

const listMock = vi.fn()

vi.mock('../api/claimCasesApi', () => ({
  listCustomerClaimAppRequests: (...args: unknown[]) => listMock(...args),
  fetchCustomerClaimAppFileBlob: vi.fn(),
}))

vi.mock('./ClaimAuthBlobImage', () => ({
  default: () => <div data-testid="thumb" />,
}))

vi.mock('./ClaimDocumentViewer', () => ({
  default: () => null,
}))

describe('ClaimCaseAppFilesImportModal (t964)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    listMock.mockReset()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows empty group message, selection count, and disables attached files', async () => {
    listMock.mockResolvedValue({
      requests: [
        {
          id: 1,
          title: '통원',
          memo: null,
          status: 'submitted',
          submittedAt: '2026-01-02T00:00:00.000Z',
          files: [
            {
              id: 10,
              fileName: 'a.jpg',
              contentType: 'image/jpeg',
              fileSize: 100,
              uploadedAt: null,
            },
            {
              id: 11,
              fileName: 'b.pdf',
              contentType: 'application/pdf',
              fileSize: 200,
              uploadedAt: null,
            },
          ],
        },
        {
          id: 2,
          title: '빈 접수',
          memo: '메모',
          status: 'submitted',
          submittedAt: '2026-01-01T00:00:00.000Z',
          files: [],
        },
      ],
    })

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <ClaimCaseAppFilesImportModal
          open
          token="tok"
          customerId={5}
          attached={[
            {
              id: 'att-1',
              source: 'customer_app',
              customerFileId: 10,
              fileName: 'a.jpg',
              contentType: 'image/jpeg',
              size: 100,
              storageKey: 'k',
            },
          ]}
          busy={false}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />,
      )
      await Promise.resolve()
    })

    const shell = document.body.querySelector('.claim-app-files-import')
    expect(shell?.textContent).toContain('고객 첨부자료 불러오기')
    expect(shell?.textContent).toContain('첨부 가능한 자료가 없습니다.')
    expect(shell?.textContent).toContain('선택 0개')
    expect(shell?.textContent).toContain('첨부됨')

    const checkboxes = [...(shell?.querySelectorAll('input[type="checkbox"]') ?? [])]
    const selectable = checkboxes.find((el) => {
      const row = el.closest('.claim-app-files-import__file')
      return row?.textContent?.includes('b.pdf')
    }) as HTMLInputElement
    expect(selectable).toBeTruthy()
    await act(async () => {
      selectable.click()
    })
    expect(shell?.textContent).toContain('선택 1개')

    act(() => root.unmount())
  })
})