import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const sectionFieldsSource = readFileSync(
  join(root, 'features/customers/components/CustomerAccountSectionFields.tsx'),
  'utf8',
)
const readBlockSource = readFileSync(
  join(root, 'features/customers/components/CustomerAccountReadBlock.tsx'),
  'utf8',
)
const basicSectionSource = readFileSync(
  join(root, 'features/customers/components/detail-quick-crud/CustomerBasicInfoQuickSection.tsx',
  ),
  'utf8',
)
const indexCss = readFileSync(join(root, 'index.css'), 'utf8')
const spacingCss = readFileSync(
  join(root, 'features/customers/components/customer-form-spacing.css'),
  'utf8',
)

describe('customer account layout / bankName', () => {
  it('form uses two-row account section structure', () => {
    expect(sectionFieldsSource).toContain('customer-account-section-fields__row--split')
    expect(sectionFieldsSource).toContain('customer-account-section-fields__row--account')
    expect(sectionFieldsSource).toContain('CustomerBankNameField')
    expect(sectionFieldsSource).toMatch(/label="이체일"/)
  })

  it('read block copies account number only', () => {
    expect(readBlockSource).toMatch(/CustomerCopyButton text=\{accountNumber\}/)
    expect(readBlockSource).not.toMatch(/bankName.*CustomerCopyButton/)
    expect(basicSectionSource).toContain('CustomerAccountReadBlock')
  })

  it('scopes profile spacing variables on basic-info containers', () => {
    expect(indexCss).toMatch(/\.customer-detail-read\s*\{[\s\S]*--customer-profile-item-gap/)
    expect(indexCss).toMatch(
      /\.customer-basic-core-edit-fields[\s\S]*--customer-profile-label-gap:[\s\S]*--customer-profile-item-gap/,
    )
  })

  it('defines edit-surface spacing modifiers for forms', () => {
    expect(spacingCss).toContain('.customer-form-edit-surface--pc')
    expect(spacingCss).toContain('.customer-form-edit-surface--mobile')
    expect(spacingCss).toMatch(/gap:\s*6px/)
  })
})