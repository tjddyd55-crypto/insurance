import type { PDFDocumentProxy } from 'pdfjs-dist'

export type ViewerFrame =
  | {
    materialId: string
    kind: 'pdf'
    document: PDFDocumentProxy
    pageNumber: number
  }
  | {
    materialId: string
    kind: 'image'
    url: string
  }

export function currentViewerFrame(
  frame: ViewerFrame | null,
  current: { material: { id: string }; pdfPageNumber: number } | null,
): ViewerFrame | null {
  if (!current || frame?.materialId !== current.material.id) return null
  return frame.kind === 'pdf' ? { ...frame, pageNumber: current.pdfPageNumber } : frame
}
