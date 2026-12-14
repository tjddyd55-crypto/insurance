import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CustomerCarAttachmentsSection } from './CustomerCarAttachmentsSection'

vi.mock('../api/customerCarFilesApi', () => ({
  listCustomerCarFiles: vi.fn().mockResolvedValue([]),
  uploadCustomerCarFiles: vi.fn(),
  viewCustomerCarFile: vi.fn(),
  downloadCustomerCarFile: vi.fn(),
  removeCustomerCarFile: vi.fn(),
  renameCustomerCarFile: vi.fn(),
}))

vi.mock('../../../hooks/useIsMobile', () => ({
  default: () => false,
}))

vi.mock('../../../components/dialog', () => ({
  useConfirmDialog: () => ({ confirm: vi.fn(), confirmDialog: null }),
}))

describe('CustomerCarAttachmentsSection', () => {
  it('기본 화면에 업로드 버튼만 두고 인라인 FileUploader 영역은 렌더하지 않는다', () => {
    const html = renderToStaticMarkup(
      <CustomerCarAttachmentsSection customerId={1} carId={2} token="tok" />,
    )
    expect(html).toContain('customer-car-attachments__upload-btn')
    expect(html).toContain('업로드')
    expect(html).not.toContain('파일을 드래그하거나 클릭하여 업로드')
  })

  it('canMutate가 아니면 업로드 버튼을 숨긴다', () => {
    const html = renderToStaticMarkup(
      <CustomerCarAttachmentsSection customerId={1} carId={2} token={null} />,
    )
    expect(html).not.toContain('customer-car-attachments__upload-btn')
  })
})