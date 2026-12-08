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

  it('USER·GA_STAFF 메뉴에서 교육일정과 원수사 연락처 조회를 업무편의 그룹에 나란히 둔다', () => {
    const sectionOf = (entries: ReturnType<typeof buildAppMenuForSession>, path: string) => {
      let current: string | null = null
      for (const entry of entries) {
        if (entry.type === 'section') current = entry.label
        if (entry.type === 'link' && entry.path === path) return current
      }
      return null
    }
    const userMenu = buildAppMenuForSession('USER', 'GA10', '서울지점')
    expect(sectionOf(userMenu, '/education-schedule')).toBe('업무편의')
    expect(sectionOf(userMenu, '/insurance/contacts')).toBe('업무편의')
    const userLinks = userMenu.filter((entry) => entry.type === 'link')
    const educationIdx = userLinks.findIndex((entry) => entry.type === 'link' && entry.path === '/education-schedule')
    expect(userLinks[educationIdx + 1]).toMatchObject({ type: 'link', label: '원수사 연락처', path: '/insurance/contacts' })
    expect(sectionOf(userMenu, '/sms/send')).toBe('업무편의')
    expect(sectionOf(userMenu, '/service-integrations')).toBe('내정보')
    expect(sectionOf(userMenu, '/todos')).toBe('할일 및 알림')

    const staffMenu = buildAppMenuForSession('GA_STAFF', 'GA10', '서울지점')
    expect(sectionOf(staffMenu, '/education-schedule')).toBe('업무편의')
    expect(sectionOf(staffMenu, '/insurance/contacts')).toBe('업무편의')
    const staffLinks = staffMenu.filter((entry) => entry.type === 'link')
    const staffEducationIdx = staffLinks.findIndex((entry) => entry.type === 'link' && entry.path === '/education-schedule')
    expect(staffLinks[staffEducationIdx + 1]).toMatchObject({ type: 'link', label: '원수사 연락처', path: '/insurance/contacts' })
    // 조회·관리 메뉴 통합: 별도 '원수사 연락처 관리' 링크는 없다 (경로는 /insurance/contacts 로 리다이렉트)
    expect(sectionOf(staffMenu, '/insurance/company-registry')).toBeNull()
    expect(sectionOf(staffMenu, '/feature-request')).toBe('업무편의')
  })
})
