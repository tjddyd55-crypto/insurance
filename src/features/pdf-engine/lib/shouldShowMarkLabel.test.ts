import { describe, expect, it } from 'vitest'
import { shouldShowMarkLabel } from './shouldShowMarkLabel'

describe('shouldShowMarkLabel', () => {
  const mark = { id: 'field-a', selected: false as boolean | undefined }

  it('shows label when mark is selected', () => {
    expect(shouldShowMarkLabel({ ...mark, selected: true }, null)).toBe(true)
  })

  it('shows label when mark id matches hoveredMarkId', () => {
    expect(shouldShowMarkLabel(mark, 'field-a')).toBe(true)
  })

  it('hides label when not selected and not hovered', () => {
    expect(shouldShowMarkLabel(mark, null)).toBe(false)
    expect(shouldShowMarkLabel(mark, 'other-field')).toBe(false)
  })

  it('shows label when both selected and hovered', () => {
    expect(shouldShowMarkLabel({ ...mark, selected: true }, 'field-a')).toBe(true)
  })
})