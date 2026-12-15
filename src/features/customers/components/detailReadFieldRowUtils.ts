import type { ReactNode } from 'react'

/** Placeholder strings shown when a read field has no registered value. */
export const DETAIL_READ_EMPTY_DISPLAY_VALUES = new Set(['', '—', '내용 없음'])

export function isDetailReadEmptyDisplayValue(children: ReactNode): boolean {
  if (children == null || children === false) {
    return true
  }
  if (typeof children === 'string') {
    return DETAIL_READ_EMPTY_DISPLAY_VALUES.has(children.trim())
  }
  if (typeof children === 'number') {
    return false
  }
  return false
}