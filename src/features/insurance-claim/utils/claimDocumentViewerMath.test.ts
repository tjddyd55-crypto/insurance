import { describe, expect, it } from 'vitest'
import {
  clampViewerZoom,
  computeFitScale,
  pinchScaleFromDistances,
  pointerDistance,
} from './claimDocumentViewerMath'

describe('claimDocumentViewerMath', () => {
  it('clampViewerZoom', () => {
    expect(clampViewerZoom(0.1)).toBe(0.5)
    expect(clampViewerZoom(99)).toBe(4)
    expect(clampViewerZoom(1.25)).toBe(1.25)
  })

  it('pointerDistance and pinch scale', () => {
    expect(pointerDistance(0, 0, 3, 4)).toBe(5)
    expect(pinchScaleFromDistances(100, 200, 1)).toBe(2)
    expect(pinchScaleFromDistances(0, 100, 1)).toBe(1)
  })

  it('pinchScaleFromDistances doubles zoom when finger span doubles from fit base', () => {
    const fitZoom = 0.8
    expect(pinchScaleFromDistances(120, 240, fitZoom)).toBe(1.6)
    expect(pinchScaleFromDistances(120, 60, fitZoom)).toBe(0.5)
  })

  it('computeFitScale', () => {
    expect(computeFitScale(400, 424, 24)).toBe(1)
    expect(computeFitScale(800, 424, 24)).toBe(0.5)
  })
})