import type { ReactNode } from 'react'
import { isDetailReadEmptyDisplayValue } from './detailReadFieldRowUtils'

export type DetailReadFieldRowProps = {
  label: string
  children: ReactNode
  className?: string
}

/** Native-style label/value read row (PC accordion + embedded quick sections). */
export function DetailReadFieldRow({ label, children, className }: DetailReadFieldRowProps) {
  const valueClassName = isDetailReadEmptyDisplayValue(children)
    ? 'customer-detail-read__field-value customer-detail-read__field-value--empty'
    : 'customer-detail-read__field-value'

  return (
    <div className={`customer-detail-read__field-row${className ? ` ${className}` : ''}`}>
      <span className="customer-detail-read__field-label">{label}</span>
      <div className={valueClassName}>{children}</div>
    </div>
  )
}
