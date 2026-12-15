import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const cssPath = join(dirname(fileURLToPath(import.meta.url)), 'work-dashboard.css')
const css = readFileSync(cssPath, 'utf8')

describe('work-dashboard.css layout SSOT', () => {
  it('scopes mobile grids to page--mobile and variant--mobile (not viewport-only)', () => {
    expect(css).toContain('.work-dashboard-page--mobile .work-dashboard__status-grid')
    expect(css).toContain('.work-dashboard--mobile .work-dashboard__status-grid')
    expect(css).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
    expect(css).toContain('.work-dashboard-page--mobile .work-dashboard__panels')
    expect(css).toMatch(/\.work-dashboard-page--mobile \.work-dashboard__panels[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  })

  it('scopes PC grids to page--pc and variant--pc', () => {
    expect(css).toContain('.work-dashboard-page--pc .work-dashboard__status-grid')
    expect(css).toMatch(/grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/)
  })

  it('keeps mobile menu visible only on mobile page modifier', () => {
    expect(css).toContain('.work-dashboard-page--mobile .dashboard-mobile-menu')
    expect(css).toContain('.work-dashboard-page--pc .dashboard-mobile-menu')
    expect(css).toMatch(/\.work-dashboard-page--pc \.dashboard-mobile-menu\s*\{[^}]*display:\s*none/)
  })
})