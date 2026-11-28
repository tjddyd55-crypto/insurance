import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isGaAdminAllowedPath } from '../../auth/gaAdminPathPolicy'
import { isGaStaffAllowedPath } from '../../auth/gaStaffPathPolicy'
import { buildAppMenuForSession } from '../../dashboard/gaTenantMenu'

const path = '/education-schedule'
const sessions = ['USER', 'GA_ADMIN', 'GA_STAFF', 'SUPER_ADMIN']

describe('교육일정 공통 메뉴', () => {
  it.each([
    '../../dashboard/pages/DashboardPage.tsx',
    '../../../layouts/AppWorkspaceLayout.tsx',
    '../../../components/layout/PCTopNavigation.tsx',
  ])('공용 메뉴 빌더를 사용하는 진입점 %s', (file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    expect(source).toMatch(/\bbuildAppMenuForSession\(/)
    expect(source).not.toContain(path)
  })

  it.each(sessions)('%s 메뉴는 같은 이름과 경로를 사용한다', (role) => {
    const contexts = [{ includeMemo: false }, { includeMemo: true }, { includeMemo: true, teamMenuManageVisible: true }]
    for (const options of contexts) {
      const entries = buildAppMenuForSession(role, 'GA10', '서울지점', options)
      expect(entries.filter((entry) => entry.type === 'link' && entry.path === path)).toEqual([
        { type: 'link', label: '교육일정', path },
      ])
    }
  })

  it('채널 담당자와 공용 가입자에 대해서는 메뉴를 표시하지 않고 GA 역할 경로는 허용한다', () => {
    for (const role of ['INSURER_MANAGER', 'LOSS_ADJUSTER', 'USER']) {
      expect(buildAppMenuForSession(role, 'GENERAL', '공용')).not.toContainEqual({ type: 'link', label: '교육일정', path })
    }
    expect(isGaAdminAllowedPath(path)).toBe(true)
    expect(isGaStaffAllowedPath(path)).toBe(true)
  })
})
