import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { isDetailReadEmptyDisplayValue } from './detailReadFieldRowUtils'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const fieldRowSource = readFileSync(
  join(root, 'features/customers/components/DetailReadFieldRow.tsx'),
  'utf8',
)
const indexCss = readFileSync(join(root, 'index.css'), 'utf8')

describe('detailReadFieldRowUtils', () => {
  it('treats dash, blank, and placeholder copy as empty display values', () => {
    expect(isDetailReadEmptyDisplayValue('—')).toBe(true)
    expect(isDetailReadEmptyDisplayValue('')).toBe(true)
    expect(isDetailReadEmptyDisplayValue('   ')).toBe(true)
    expect(isDetailReadEmptyDisplayValue('내용 없음')).toBe(true)
    expect(isDetailReadEmptyDisplayValue('홍길동')).toBe(false)
    expect(isDetailReadEmptyDisplayValue(createElement('span', null, '남'))).toBe(false)
    expect(isDetailReadEmptyDisplayValue(42)).toBe(false)
  })

  it('wires empty modifier class in DetailReadFieldRow', () => {
    expect(fieldRowSource).toContain('customer-detail-read__field-value--empty')
    expect(fieldRowSource).toContain('isDetailReadEmptyDisplayValue')
  })

  it('defines scoped CSS for muted empty field values', () => {
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-detail-read__field-value--empty\s*\{[^}]*font-weight:\s*400/s,
    )
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-detail-read__field-value--empty\s*\{[^}]*color:\s*var\(--text-sub\)/s,
    )
  })
})