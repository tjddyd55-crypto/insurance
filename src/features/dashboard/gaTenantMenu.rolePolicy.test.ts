import { describe, expect, it } from 'vitest'

import { AI_SECRETARY_MENU_ITEM, buildAppMenuForSession } from './gaTenantMenu'

function linkLabels(entries: ReturnType<typeof buildAppMenuForSession>): string[] {
  return entries.filter((e) => e.type === 'link').map((e) => (e.type === 'link' ? e.label : ''))
}

function linkPaths(entries: ReturnType<typeof buildAppMenuForSession>): string[] {
  return entries.filter((e) => e.type === 'link').map((e) => (e.type === 'link' ? e.path : ''))
}

const USER_WORK_LABELS = [
  '오늘의 TA',
  '고객리스트',
  '계약고객',
  '미계약고객',
  '원수사소식지',
  '신청서 작성',
  '팀원리스트',
  '문자 발송',
  '서비스 연동',
  '내정보관리',
]

const GA_ADMIN_OPS_LABELS = [
  'GA 관리 허브',
  '공지사항',
  'PDF 문서 템플릿',
  'GA전용 소식지 관리',
  '보안 감사 로그',
  '계정 설정',
]

describe('buildAppMenuForSession — 역할별 메뉴 정책', () => {
  it('GA_STAFF 에게 GA전용 소식지 관리·작성자 관리 메뉴를 노출하지 않는다', () => {
    const labels = linkLabels(buildAppMenuForSession('GA_STAFF', 'TEST', 'Test GA'))
    expect(labels).not.toContain('GA전용 소식지 관리')
    expect(labels).not.toContain('소식지 관리')
    expect(labels).not.toContain('보험청구 설정')
    expect(labels).not.toContain('PDF 문서 템플릿')
    expect(labels).not.toContain('원수사 연락처 관리')
    expect(labels).toContain('원수사 연락처')
    expect(labels).toContain('공유 계정 관리')
    expect(labels).toContain('문의 / 기능 요청')
    expect(labels).not.toContain('전자서명 발송')
    expect(labels).not.toContain('원수사 담당자 관리')
    expect(labels).toEqual(['AI 비서', '교육일정', '원수사 연락처', '공유 계정 관리', '문의 / 기능 요청', '조회', '등록'])
    for (const label of USER_WORK_LABELS) {
      expect(labels).not.toContain(label)
    }
  })

  it('GA_ADMIN 에게 관리 메뉴만 노출하고 일반 CRM 메뉴는 숨긴다', () => {
    const entries = buildAppMenuForSession('GA_ADMIN', 'TEST', 'Test GA', {
      teamMenuManageVisible: true,
      dynamicNewsletterBoards: [
        {
          label: '보드',
          slug: 'board-x',
          boardScope: 'ga',
        },
      ],
    })
    const labels = linkLabels(entries)
    for (const label of GA_ADMIN_OPS_LABELS) {
      expect(labels).toContain(label)
    }
    for (const label of USER_WORK_LABELS) {
      expect(labels).not.toContain(label)
    }
    expect(labels).not.toContain('공유 계정관리')
    expect(labels).not.toContain('팀 관리')
    expect(labels).not.toContain('보드')
    expect(linkPaths(entries)).not.toContain('/customers')
    expect(linkPaths(entries)).toEqual(
      expect.arrayContaining([
        '/ga-admin/workspace',
        '/ga-admin/notices',
        '/admin/pdf-templates',
        '/admin/newsletter-boards',
        '/admin/audit-logs',
        '/profile',
      ]),
    )
  })

  it('USER 에게는 일반 CRM 메뉴를 유지하고 GA 관리 메뉴는 숨긴다', () => {
    const entries = buildAppMenuForSession('USER', 'TEST', 'Test GA')
    const labels = linkLabels(entries)
    const firstLink = entries.find((entry) => entry.type === 'link')
    expect(firstLink).toMatchObject({ label: '대시보드', path: '/dashboard', directTopLevel: true })
    expect(labels).toContain('계약고객')
    expect(labels).toContain('미계약고객')
    expect(labels).toContain('서비스 연동')
    expect(labels).toContain('원수사소식지')
    expect(labels).not.toContain('신청서 작성')
    expect(labels).not.toContain('신청서 작성내역')
    expect(labels).not.toContain('렌트(사고대차)')
    expect(labels).not.toContain('GA전용 소식지 관리')
    expect(labels).not.toContain('보험청구 설정')
    expect(labels).not.toContain('보안 감사 로그')
  })

  it('SUPER_ADMIN 전체 관리 메뉴는 축소되지 않는다', () => {
    const labels = linkLabels(buildAppMenuForSession('SUPER_ADMIN', undefined, undefined))
    expect(labels).toContain('GA 관리')
    expect(labels).toContain('소식지 관리')
    expect(labels).toContain('결제·구독 관리')
    expect(labels).toContain('보안 감사 로그')
    expect(labels).toContain('기능 연결 현황')
  })

  it('GA_ADMIN 에게 AI 비서 관리 메뉴를 노출하지 않는다', () => {
    const labels = linkLabels(buildAppMenuForSession('GA_ADMIN', 'TEST', 'Test GA'))
    expect(labels).not.toContain('기능 연결 현황')
  })

  it('USER 및 GA 관리자·STAFF에게 AI 비서 메뉴를 노출한다', () => {
    const userLabels = linkLabels(buildAppMenuForSession('USER', 'TEST', 'Test GA'))
    expect(userLabels).toContain(AI_SECRETARY_MENU_ITEM.label)

    const gaAdminLabels = linkLabels(buildAppMenuForSession('GA_ADMIN', 'TEST', 'Test GA'))
    expect(gaAdminLabels).toContain(AI_SECRETARY_MENU_ITEM.label)

    const staffLabels = linkLabels(buildAppMenuForSession('GA_STAFF', 'TEST', 'Test GA'))
    expect(staffLabels).toContain(AI_SECRETARY_MENU_ITEM.label)
    for (const role of ['GA_ADMIN','GA_STAFF'] as const) {
      expect(linkPaths(buildAppMenuForSession(role, 'TEST', 'Test GA'))).toEqual(expect.arrayContaining(['/portal/newsletters','/portal/newsletters/upload']))
    }
    expect(linkPaths(buildAppMenuForSession('USER','TEST','Test GA'))).not.toContain('/portal/newsletters/upload')
    expect(linkPaths(buildAppMenuForSession('INSURER_MANAGER','TEST','Test GA'))).not.toContain('/portal/newsletters/upload')
  })
})


it('USER 업무 메뉴 이동과 독립 메뉴를 유지한다', () => {
  const entries = buildAppMenuForSession('USER', 'TEST', 'Test GA')
  const sections: Record<string, string[]> = {}
  let section = ''
  for (const entry of entries) {
    if (entry.type === 'section') { section = entry.label; sections[section] = [] }
    else if (entry.type === 'link' && entry.directTopLevel) { section = ''; sections[entry.label] = [entry.path] }
    else if (entry.type === 'link' && section) sections[section].push(entry.path)
  }
  expect(sections['일정관리']).toEqual(expect.arrayContaining(['/ta-call', '/todos', '/notifications', '/education-schedule']))
  expect(sections['고객관리']).not.toContain('/premium-payments')
  expect(sections['고객관리']).not.toContain('/claim-requests')
  expect(sections['청구하기']).toEqual(['/insurance-claim/new'])
  expect(sections['문자 발송']).toEqual(['/sms/send'])
  expect(sections['메모']).toEqual(['/memo'])
  expect(sections['업무편의']).toContain('/premium-payments')
  expect(sections['고객 상담']).toEqual(expect.arrayContaining(['/profile/mobile-card', '/consultation-leads']))
  expect(sections['신청서']).toBeUndefined()
})
