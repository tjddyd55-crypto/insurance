import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const basicSectionSource = readFileSync(
  join(root, 'features/customers/components/detail-quick-crud/CustomerBasicInfoQuickSection.tsx'),
  'utf8',
)
const copyButtonSource = readFileSync(
  join(root, 'features/customers/components/CustomerAccountNumberField.tsx'),
  'utf8',
)

describe('customer auto debit read / copy', () => {
  it('copy button only receives account number text', () => {
    expect(basicSectionSource).toMatch(/CustomerCopyButton text=\{notes\.accountNumber\}/)
    expect(basicSectionSource).not.toMatch(/autoDebitDay.*CustomerCopyButton/)
  })

  it('formats auto debit display via helper', () => {
    expect(basicSectionSource).toContain('formatCustomerAutoDebitDayDisplay')
  })

  it('copy helper copies trimmed account text only', () => {
    expect(copyButtonSource).toContain('copyTextToClipboard(trimmed)')
    expect(copyButtonSource).toContain('계좌번호 값만')
  })
})