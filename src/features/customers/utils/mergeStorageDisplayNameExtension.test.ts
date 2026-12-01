import { describe, expect, it } from 'vitest'
import { mergeDisplayNameKeepingExtension } from './mergeStorageDisplayNameExtension'

describe('mergeDisplayNameKeepingExtension', () => {
  it('appends original extension when missing', () => {
    expect(mergeDisplayNameKeepingExtension('주행거리 사진', 'dash.jpg')).toBe('주행거리 사진.jpg')
  })

  it('keeps extension when already present', () => {
    expect(mergeDisplayNameKeepingExtension('보험증권.pdf', 'policy.pdf')).toBe('보험증권.pdf')
  })
})
