import { expect, it } from 'vitest'
import { currentViewerFrame, type ViewerFrame } from './currentViewerFrame'

it('never displays the previous material while loading or retrying another page', () => {
  const previous: ViewerFrame = { kind: 'image', materialId: 'old', url: 'blob:old' }
  const next = { material: { id: 'new' }, pdfPageNumber: 1 }
  expect(currentViewerFrame(previous, next)).toBeNull()
  expect(currentViewerFrame(previous, null)).toBeNull()
  expect(currentViewerFrame(null, next)).toBeNull()
  const loaded = { ...previous, materialId: 'new', url: 'blob:new' }
  expect(currentViewerFrame(loaded, next)).toBe(loaded)
})
