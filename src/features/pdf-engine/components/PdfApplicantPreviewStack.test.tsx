// @vitest-environment jsdom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DEFAULT_PDF_FIELD_DATA_MAPPING, type PdfFieldSpec } from '../types'
import { PdfApplicantPreviewStack, type PdfApplicantPreviewHandle } from './PdfApplicantPreviewStack'

const load = vi.hoisted(() => vi.fn())
vi.mock('pdfjs-dist', () => ({ getDocument: load, version: 'test' }))
vi.mock('../../../lib/pdfjs/setupWorker', () => ({ setupPdfWorker() {} }))

it('retains the mounted page anchor on input changes and releases the document on exit', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() { return } disconnect() { return } })
  const doc = { numPages: 1, getPage: () => new Promise(() => {}), destroy: vi.fn(async () => {}) }
  load.mockReturnValue({ promise: Promise.resolve(doc) })
  const fields: PdfFieldSpec[] = [{
    fieldKey: 'test', label: 'test', fieldType: 'text', required: false, orderIndex: 0,
    inputRole: 'customer', dataMapping: DEFAULT_PDF_FIELD_DATA_MAPPING, options: null,
    placements: [{ page: 0, x: 0, y: 0, width: null, height: null, fontSize: null, align: 'left', optionValue: null }],
  }]
  const host = document.createElement('div')
  const root = createRoot(host)
  const ref = createRef<PdfApplicantPreviewHandle>()
  const bytes = new ArrayBuffer(10)
  const show = (test: string) => root.render(<PdfApplicantPreviewStack ref={ref} pdfBuffer={bytes}
    fields={fields} values={{ test }} highlightedFieldKey={null} />)
  try {
    await act(async () => show('one'))
    const node = host.querySelector<HTMLDivElement>('.pdf-applicant-preview__page-wrap')!
    node.scrollIntoView = vi.fn()
    await act(async () => show('two'))
    ref.current?.scrollToField('test')
    expect(node.scrollIntoView).toHaveBeenCalledOnce()
    expect(load).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
  expect(doc.destroy).toHaveBeenCalledOnce()
})
