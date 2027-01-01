import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import WorkDashboard from './WorkDashboard'
import type { WorkDashboardSummary } from '../api/workDashboardApi'

function baseSummary(over: Partial<WorkDashboardSummary> = {}): WorkDashboardSummary {
  return {
    generatedAt: '2026-12-15T00:00:00.000Z',
    todayYmd: '2026-12-15',
    greetingDateLabel: '12월 15일 월요일',
    userDisplayName: '테스트FC',
    role: 'USER',
    sectionFlags: {
      statusCards: true,
      quickActions: true,
      customerStats: true,
      schedulePanels: true,
      claimPanels: true,
      customerAlerts: true,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: true,
      consultations: true,
    },
    sections: {
      todosToday: { status: 'ok', data: { todayCount: 2, incompleteCount: 1, overdueCount: 0 } },
      scheduleToday: { status: 'ok', data: { todayCount: 1, nextScheduleLabel: null } },
      claimRequestsNew: { status: 'ok', data: { count: 0 } },
      unreadNewsletters: { status: 'error', message: 'fail' },
    },
    ...over,
  }
}

const render = (
  summary: WorkDashboardSummary | null,
  loading = false,
  variant: 'pc' | 'mobile' = 'pc',
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <WorkDashboard
        variant={variant}
        loading={loading}
        error=""
        summary={summary}
        user={{ role: 'USER', name: '테스트FC' }}
        onRetry={() => undefined}
      />
    </MemoryRouter>,
  )

describe('WorkDashboard', () => {
  it('renders hero and section titles for USER', () => {
    const html = render(baseSummary())
    expect(html).toContain('오늘의 보험 업무')
    expect(html).not.toContain('안녕하세요, 테스트FC님')
    expect(html).toContain('오늘의 일정')
    expect(html).toContain('오늘 할 일')
    expect(html).not.toContain('고객 현황')
    expect(html).not.toContain('디자인 시안')
  })

  it('shows loading placeholder without summary', () => {
    const html = render(null, true)
    expect(html).toContain('업무 현황을 불러오는 중')
  })

  it('mobile variant exposes work-dashboard--mobile root class', () => {
    const html = render(baseSummary(), false, 'mobile')
    expect(html).toContain('work-dashboard--mobile')
    expect(html).not.toContain('work-dashboard--pc')
  })

  it('insurer news row omits bullet when title is empty', () => {
    const html = render(
      baseSummary({
        sections: {
          ...baseSummary().sections,
          latestInsurerNews: {
            status: 'ok',
            data: {
              items: [
                {
                  id: '1',
                  title: '',
                  companyLabel: 'KB손보',
                  dateLabel: '2026-12-15',
                  isNew: false,
                },
              ],
            },
          },
        },
      }),
    )
    expect(html).toContain('KB손보')
    expect(html).not.toContain('KB손보 · ')
  })

  it('insurer news row joins company and title with bullet', () => {
    const html = render(
      baseSummary({
        sections: {
          ...baseSummary().sections,
          latestInsurerNews: {
            status: 'ok',
            data: {
              items: [
                {
                  id: '2',
                  title: '신규 상품 안내',
                  companyLabel: 'KB손보',
                  dateLabel: '2026-12-15',
                  isNew: true,
                },
              ],
            },
          },
        },
      }),
    )
    expect(html).toContain('KB손보 · 신규 상품 안내')
  })

  it('GA_ADMIN role summary hides status cards in markup', () => {
    const html = render(
      baseSummary({
        role: 'GA_ADMIN',
        sectionFlags: {
          statusCards: false,
          quickActions: false,
          customerStats: false,
          schedulePanels: false,
          claimPanels: false,
          customerAlerts: false,
          insurerNews: true,
          gaNotices: true,
          customerAppSms: false,
          consultations: false,
        },
      }),
    )
    expect(html).not.toContain('오늘 할 일')
    expect(html).toContain('최신 원수사 소식지')
  })
})