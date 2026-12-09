import { describe, expect, it } from 'vitest'

import { buildAppMenuForSession } from './gaTenantMenu'

function sectionOfLink(
  entries: ReturnType<typeof buildAppMenuForSession>,
  path: string,
): string | null {
  let current: string | null = null
  for (const entry of entries) {
    if (entry.type === 'section') {
      current = entry.label
    } else if (entry.type === 'link' && entry.path === path) {
      return current
    }
  }
  return null
}

describe('gaTenantMenu — Issue #359 서비스 연동·문자 발송', () => {
  it('서비스 연동은 내정보, 문자 발송은 독립 메뉴에 둔다', () => {
    const menu = buildAppMenuForSession('USER', 'TEST', 'Test GA')
    const labels = menu.filter((e) => e.type === 'link').map((e) => (e.type === 'link' ? e.label : ''))

    expect(sectionOfLink(menu, '/service-integrations')).toBe('내정보')
    expect(menu).toContainEqual(expect.objectContaining({ path: '/sms/send', directTopLevel: true }))
    expect(labels.filter((label) => label === '서비스 연동')).toHaveLength(1)
    expect(labels).not.toContain('문자설정')
  })
})