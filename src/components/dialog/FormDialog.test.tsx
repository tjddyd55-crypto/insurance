import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const baseDialogMock = vi.fn<(props: Record<string, unknown>) => null>(() => null)

vi.mock('./BaseDialog', () => ({
  BaseDialog: (props: Record<string, unknown>) => {
    baseDialogMock(props)
    return props.children ?? null
  },
}))

const { FormDialog } = await import('./FormDialog')

describe('FormDialog', () => {
  beforeEach(() => {
    baseDialogMock.mockClear()
  })

  it('defaults to blocking backdrop and ESC dismiss', () => {
    renderToStaticMarkup(
      createElement(
        FormDialog,
        {
          open: true,
          title: '입력',
          onClose: vi.fn(),
          children: '본문',
        },
      ),
    )

    expect(baseDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        closeOnBackdrop: false,
        closeOnEsc: false,
      }),
    )
  })

  it('renders explicit close control in header', () => {
    const html = renderToStaticMarkup(
      createElement(
        FormDialog,
        {
          open: true,
          title: '입력',
          onClose: vi.fn(),
          children: '본문',
        },
      ),
    )

    expect(html).toContain('form-dialog__close')
    expect(html).toContain('aria-label="닫기"')
  })

  it('renders optional description under the title without dropping the close button', () => {
    const html = renderToStaticMarkup(
      createElement(
        FormDialog,
        {
          open: true,
          title: '입력',
          description: '안내 문구',
          onClose: vi.fn(),
          children: '본문',
        },
      ),
    )

    expect(html).toContain('form-dialog__description')
    expect(html).toContain('안내 문구')
    expect(html).toContain('form-dialog__close')
    expect(html).toContain('form-dialog__title')
  })
})
