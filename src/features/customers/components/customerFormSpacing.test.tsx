import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const componentsDir = dirname(fileURLToPath(import.meta.url))
const spacingCss = readFileSync(join(componentsDir, 'customer-form-spacing.css'), 'utf8')
const basicCoreSource = readFileSync(
  join(componentsDir, 'detail-quick-crud/CustomerBasicCoreEditFields.tsx'),
  'utf8',
)
const editFormSource = readFileSync(join(componentsDir, 'CustomerEditForm.tsx'), 'utf8')
const dialogSource = readFileSync(
  join(componentsDir, 'detail-quick-crud/CustomerQuickFormDialog.tsx'),
  'utf8',
)
const surfaceSource = readFileSync(join(componentsDir, 'customerFormEditSurface.ts'), 'utf8')

describe('customerFormSpacing', () => {
  it('imports dedicated spacing stylesheet from edit surfaces', () => {
    expect(basicCoreSource).toContain('customer-form-spacing.css')
    expect(basicCoreSource).toContain('customerFormEditSurfaceClass')
    expect(editFormSource).toContain('customer-form-spacing.css')
    expect(dialogSource).toContain('customer-form-spacing.css')
  })

  it('uses pc and mobile edit surface modifiers on form roots', () => {
    expect(surfaceSource).toContain('customer-form-edit-surface--pc')
    expect(surfaceSource).toContain('customer-form-edit-surface--mobile')
    expect(spacingCss).not.toContain('.pc-root')
    expect(spacingCss).not.toContain('.mobile-root')
  })

  it('targets full edit form grid children for major sections', () => {
    expect(spacingCss).toMatch(
      /\.customer-form-edit-surface--pc\.customer-edit-form \.field-grid-customers:not\(\.customer-industry-template-fields\) > :not\(\.customer-form-compact-grid\)/,
    )
  })

  it('does not force two-column grid on quick dialog fields', () => {
    expect(spacingCss).not.toMatch(
      /customer-quick-form-dialog__fields[\s\S]*grid-template-columns:\s*repeat\(2/,
    )
    expect(spacingCss).toMatch(/customer-quick-form-dialog__fields[\s\S]*flex-direction:\s*column/)
  })

  it('scopes inline edit actions under edit surface parent', () => {
    expect(spacingCss).toMatch(
      /\.customer-form-edit-surface--pc\.customer-detail-read__field-list--editing \.customer-detail-read__inline-edit-actions/,
    )
  })
})