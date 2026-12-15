import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const indexCss = readFileSync(join(root, 'index.css'), 'utf8')
const medicalReadSource = readFileSync(
  join(root, 'features/customers/components/CustomerMedicalHistoryRead.tsx'),
  'utf8',
)
const basicSectionSource = readFileSync(
  join(root, 'features/customers/components/detail-quick-crud/CustomerBasicInfoQuickSection.tsx'),
  'utf8',
)

describe('customerDetailTypography', () => {
  it('defines shared label/value/hint/empty typography tokens', () => {
    expect(indexCss).toContain('.customer-detail-read__label')
    expect(indexCss).toContain('.customer-detail-read__value')
    expect(indexCss).toContain('.customer-detail-read__hint')
    expect(indexCss).toContain('.customer-detail-read__empty')
    expect(indexCss).toMatch(/\.customer-detail-read__field-label[\s\S]*color:\s*var\(--text-sub\)/)
    expect(indexCss).toMatch(/\.customer-detail-read__field-value[\s\S]*font-weight:\s*600/)
    expect(indexCss).toMatch(/\.customer-detail-read__field-label[\s\S]*font-weight:\s*400/)
  })

  it('applies muted question and hint styles in health subsection', () => {
    expect(medicalReadSource).toContain('customer-detail-read__info-label')
    expect(medicalReadSource).toContain('customer-detail-read__info-hint')
    expect(medicalReadSource).toContain('customer-detail-read__info-answer')
    expect(indexCss).toMatch(/\.customer-detail-read__field-question\s*\{[^}]*color:\s*var\(--text-sub\)/s)
    expect(indexCss).toMatch(/\.customer-detail-read__hint[\s\S]*font-size:\s*0\.8125rem/)
  })

  it('styles insurance/account subsection values as dark data text', () => {
    expect(basicSectionSource).toContain('customer-insurance-history-body')
    expect(basicSectionSource).toContain('customer-account-number-read__value')
    expect(basicSectionSource).toContain('customer-auto-debit-day-read')
    expect(basicSectionSource).toContain('자동이체일')
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-insurance-history-body[\s\S]*font-weight:\s*600/,
    )
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-account-number-read__value[\s\S]*font-weight:\s*600/,
    )
  })

  it('uses subsection titles as muted labels', () => {
    expect(basicSectionSource).toContain('customer-detail-read__subsection-title')
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-detail-read__subsection-title\s*\{[^}]*color:\s*var\(--text-sub\)/s,
    )
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-detail-read__subsection-title\s*\{[^}]*font-weight:\s*400/s,
    )
  })

  it('styles empty medical history placeholder as muted text', () => {
    expect(medicalReadSource).toContain('customer-detail-read__info-answer--empty')
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-detail-read__info-answer--empty\s*\{[^}]*font-weight:\s*400/s,
    )
  })

  it('scopes medical history sub-labels under detail read with normal weight', () => {
    expect(medicalReadSource).toContain('customer-medical-history-read__sub-label')
    expect(indexCss).toMatch(
      /\.customer-detail-read \.customer-medical-history-read__sub-label\s*\{[^}]*font-weight:\s*400/s,
    )
    expect(indexCss).not.toMatch(
      /^\.customer-medical-history-read__sub-label\s*\{/m,
    )
  })

  it('scopes muted profile section titles to customer-form-section--profile only', () => {
    expect(indexCss).toMatch(
      /\.customer-form-section--profile \.customer-form-section__title\s*\{[^}]*font-weight:\s*400/s,
    )
    expect(indexCss).toMatch(
      /\.customer-form-section--profile \.customer-form-section__title\s*\{[^}]*color:\s*var\(--text-sub\)/s,
    )
    expect(indexCss).not.toMatch(
      /\.customer-form-internal \.customer-form-section__title\s*\{/,
    )
    expect(indexCss).not.toMatch(
      /\.customer-edit-form \.customer-form-section__title\s*\{/,
    )
    expect(indexCss).not.toMatch(
      /\.customer-basic-core-edit-fields \.customer-form-section__title\s*\{/,
    )
  })

  it('styles basic-info edit field labels as muted text without widening global field__label', () => {
    expect(indexCss).toMatch(
      /\.customer-basic-core-edit-fields \.field > \.field__label[\s\S]*color:\s*var\(--text-sub\)/,
    )
    expect(indexCss).toMatch(
      /\.customer-edit-form \.customer-form-compact-grid \.field > \.field__label[\s\S]*font-weight:\s*400/,
    )
    expect(indexCss).toMatch(
      /\.customer-form-internal \.customer-form-compact-grid \.field > \.field__label[\s\S]*color:\s*var\(--text-sub\)/,
    )
    expect(indexCss).toMatch(
      /\.customer-edit-form \.customer-auto-debit-day__label[\s\S]*color:\s*var\(--text-sub\)/,
    )
    expect(indexCss).not.toMatch(
      /^\.field__label\s*\{[^}]*color:\s*var\(--text-sub\)/m,
    )
    expect(indexCss).not.toMatch(
      /\.customer-edit-form \.field > \.field__label\s*\{/,
    )
    expect(indexCss).toMatch(
      /\.customer-form-internal \.customer-contract-status-field > \.field__label[\s\S]*color:\s*var\(--text-sub\)/,
    )
  })
})
