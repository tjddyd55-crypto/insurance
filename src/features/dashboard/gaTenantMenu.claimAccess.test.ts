import { describe, expect, it } from 'vitest'

import { buildAppMenuForSession } from './gaTenantMenu'

function linkPaths(entries: ReturnType<typeof buildAppMenuForSession>): string[] {
  return entries
    .filter((entry) => entry.type === 'link')
    .map((entry) => (entry.type === 'link' ? entry.path : ''))
}

function linkLabels(entries: ReturnType<typeof buildAppMenuForSession>): string[] {
  return entries
    .filter((entry) => entry.type === 'link')
    .map((entry) => (entry.type === 'link' ? entry.label : ''))
}

function sectionLabels(entries: ReturnType<typeof buildAppMenuForSession>): string[] {
  return entries
    .filter((entry) => entry.type === 'section')
    .map((entry) => (entry.type === 'section' ? entry.label : ''))
}

describe('buildAppMenuForSession claim access', () => {
  it('groups SUPER_ADMIN menu and exposes admin claim settings only', () => {
    const menu = buildAppMenuForSession('SUPER_ADMIN', undefined, undefined)
    const paths = linkPaths(menu)
    const sections = sectionLabels(menu)

    expect(sections).toContain('사용자 / 조직 관리')
    expect(sections).toContain('결제 / 구독 관리')
    expect(sections).toContain('공지 / 운영 관리')
    expect(sections).toContain('전자문서 / 서명 관리')
    expect(sections).toContain('보험사 / 시스템 설정')

    expect(paths).toContain('/admin/claim/insurance-companies')
    expect(paths.some((path) => path.includes('/insurance-claim'))).toBe(false)
    expect(paths.some((path) => path.includes('/claim-requests'))).toBe(false)
  })

  it('exposes admin claim settings for GA_ADMIN in 업무 운영, not for GA_STAFF', () => {
    const adminPaths = linkPaths(buildAppMenuForSession('GA_ADMIN', 'TEST', 'Test GA'))
    expect(adminPaths).not.toContain('/admin/claim/insurance-companies')
    expect(adminPaths.some((path) => path.includes('/claim-requests'))).toBe(false)

    const staffPaths = linkPaths(buildAppMenuForSession('GA_STAFF', 'TEST', 'Test GA'))
    expect(staffPaths).not.toContain('/admin/claim/insurance-companies')
    expect(staffPaths.some((path) => path.includes('/insurance-claim'))).toBe(false)
  })

  it('exposes 청구하기 after 신청서 for USER and keeps customer management claim links', () => {
    const menu = buildAppMenuForSession('USER', 'TEST', 'Test GA')
    const paths = linkPaths(menu)
    const labels = linkLabels(menu)
    const sections = sectionLabels(menu)

    expect(sections).toContain('고객관리')
    expect(sections).toContain('청구하기')
    expect(sections).not.toContain('전자서명')

    const applicationHistoryIdx = labels.indexOf('신청서 작성내역')
    const claimSectionIdx = menu.findIndex((e) => e.type === 'section' && e.label === '청구하기')
    const newClaimIdx = labels.indexOf('신규 청구')
    expect(applicationHistoryIdx).toBeGreaterThan(-1)
    expect(claimSectionIdx).toBeGreaterThan(applicationHistoryIdx)
    expect(newClaimIdx).toBeGreaterThan(applicationHistoryIdx)

    expect(labels).toContain('신규 청구')
    expect(labels).toContain('청구내역')
    expect(labels).toContain('고객 앱 접수 청구')
    expect(paths).toContain('/insurance-claim/new')
    expect(paths).toContain('/insurance-claim/requests')
    expect(paths).toContain('/claim-requests?claimTab=inbox')

    expect(labels).toContain('고객소식지')
    expect(labels).toContain('청구관리')
    expect(paths).toContain('/claim-requests')
    expect(paths).toContain('/claim-requests?claimTab=news-all')

    expect(paths).not.toContain('/contracts/signatures/send')
    expect(paths).not.toContain('/contracts/signatures/history')
    expect(paths).not.toContain('/admin/claim/insurance-companies')
    expect(paths).toContain('/customers')
  })
})
