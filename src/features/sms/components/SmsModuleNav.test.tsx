import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const navSource = readFileSync(join(dir, 'SmsModuleNav.tsx'), 'utf8')
const shellCss = readFileSync(
  join(dir, '../../customers/components/workspace/CustomerWorkspacePageShell.css'),
  'utf8',
)

describe('SmsModuleNav', () => {
  it('reuses customer workspace index tabs and omits 문자설정', () => {
    expect(navSource).toContain('CustomerWorkspaceTabs')
    expect(navSource).toContain('CustomerWorkspacePageShell.css')
    expect(navSource).not.toContain('sms-module__tab')
    expect(navSource).not.toContain('문자설정')
    expect(navSource).toContain('즉시 발송')
    expect(navSource).toContain('템플릿관리')
    expect(navSource).toContain('발송내역')
  })

  it('uses the same tab list wrapper structure as customer workspace', () => {
    const tabsSource = readFileSync(
      join(dir, '../../customers/components/workspace/CustomerWorkspaceTabs.tsx'),
      'utf8',
    )
    expect(navSource).toContain('CustomerWorkspaceTabs')
    expect(navSource).not.toMatch(/<CustomerWorkspacePageShell[\s/>]/)
    expect(navSource).toMatch(/sms-module__index-tabs[\s\S]*CustomerWorkspaceTabs/)
    expect(tabsSource).toContain('customer-workspace-page__tabs')
    expect(tabsSource).toContain('customer-workspace-page__tab-scroll')
    expect(tabsSource).toContain('customer-workspace-page__tab--active')
  })

  it('inherits workspace tab tokens from sms index-tabs host (build CSS regression)', () => {
    expect(shellCss).toMatch(
      /\.sms-module__index-tabs[\s\S]*--ws-tab-height-base:\s*40px/,
    )
    expect(shellCss).toMatch(
      /\.customer-workspace-page__tab[\s\S]*height:\s*var\(--ws-tab-height-base\)/,
    )
    expect(shellCss).toMatch(
      /\.customer-workspace-page__tab--active[\s\S]*height:\s*var\(--ws-tab-height-active\)/,
    )
    expect(shellCss).toMatch(
      /\.pc-root\s+\.sms-module__index-tabs--pc[\s\S]*--ws-tab-height-active:\s*var\(--ws-tab-height-base\)/,
    )
    expect(shellCss).toMatch(
      /\.pc-root\s+\.customer-workspace-layout__right--page-tabs\s+\.customer-workspace-page[\s\S]*--ws-tab-active-radius:\s*var\(--ws-tab-radius\)/,
    )
  })
})