import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const navSource = readFileSync(join(dir, 'SmsModuleNav.tsx'), 'utf8')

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
})