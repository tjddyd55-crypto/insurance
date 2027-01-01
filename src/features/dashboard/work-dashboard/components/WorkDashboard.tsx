import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FormButton } from '../../../../components/form'
import type { CheckoutSummary } from '../../../insurance-billing/api/insuranceBillingApi'
import type { WorkDashboardSummary } from '../api/workDashboardApi'
import { gaNoticesListHref, reminderWithin30Href, workDashboardLinks } from '../config/workDashboardLinks'
import { canNavigateWorkDashboardPath } from '../config/workDashboardVisibility'
import { formatCount, readSectionData, scheduleItemTimeLabel, todoStatusBadge } from '../utils/workDashboardFormat'
import '../work-dashboard.css'

type UserLike = { role?: string | null; gaCode?: string | null; gaName?: string | null; name?: string | null }

function joinBulletLabelParts(...parts: Array<string | null | undefined>) {
  return parts
    .map((part) => String(part ?? '').trim())
    .filter((part) => part.length > 0)
    .join(' · ')
}

export type WorkDashboardProps = {
  variant: 'pc' | 'mobile'
  loading: boolean
  error: string
  summary: WorkDashboardSummary | null
  user: UserLike | null | undefined
  billingSummary?: CheckoutSummary | null
  onRetry: () => void
  onSmsBalanceClick?: () => void
}

export default function WorkDashboard({
  variant,
  loading,
  error,
  summary,
  user,
  billingSummary,
  onRetry,
  onSmsBalanceClick,
}: WorkDashboardProps) {
  const rootClass = `work-dashboard work-dashboard--${variant}`
  const flags = summary?.sectionFlags ?? {}
  const todayYmd = summary?.todayYmd ?? ''
  const sections = summary?.sections
  const scheduleList = readSectionData<{ items: Array<{ id: string; title: string; startAt: string; allDay: boolean; customerName: string | null; status: string }> }>(
    sections,
    'todayScheduleList',
  )
  const todosList = readSectionData<{ items: Array<{ id: string; title: string; dueTime: string | null; status: string; customerName: string | null }> }>(
    sections,
    'todayTodosList',
  )
  const claims = readSectionData<{ newIntake: number; processing: number; drafts: number }>(sections, 'insuranceClaims')
  const alerts = readSectionData<{ birthdayToday: number; ageWithin30: number; expiryWithin30: number }>(sections, 'customerAlerts')
  const insurerNews = readSectionData<{ items: Array<{ id: string; title: string; companyLabel: string; dateLabel: string; isNew: boolean }> }>(
    sections,
    'latestInsurerNews',
  )
  const gaNotices = readSectionData<{ items: Array<{ id: number; title: string; dateLabel: string; isNew: boolean }> }>(sections, 'gaNotices')
  const appSms = readSectionData<{ unreadCustomerMessages: number; scheduledSms: number }>(sections, 'customerAppSms')
  const consultations = readSectionData<{
    items: Array<{ id: number; customerId: number; customerName: string; summary: string; consultationDate: string | null }>
  }>(sections, 'recentConsultations')

  const nav = (path: string) => canNavigateWorkDashboardPath(path, user, billingSummary)
  const gaNoticesHref = gaNoticesListHref(user?.role ?? undefined)
  const ageWithin30Href = todayYmd ? reminderWithin30Href('insurance_age_date', todayYmd) : undefined
  const expiryWithin30Href = todayYmd ? reminderWithin30Href('car_expiry', todayYmd) : undefined
  const sectionFailed = (key: string) => sections?.[key]?.status === 'error'

  return (
    <div className={rootClass}>
      <header className="work-dashboard__hero">
        <h1 className="work-dashboard__title">오늘의 보험 업무</h1>
      </header>

      {error ? (
        <div className="work-dashboard__banner work-dashboard__banner--error" role="alert">
          <span>{error}</span>
          <FormButton htmlType="button" variant="secondary" size="sm" className="work-dashboard__retry" onClick={onRetry}>
            다시 시도
          </FormButton>
        </div>
      ) : null}

      {loading && !summary ? <p className="work-dashboard__loading">업무 현황을 불러오는 중…</p> : null}

      {flags.quickActions ? (
        <section className="work-dashboard__block">
          <h2 className="work-dashboard__block-title">빠른 업무</h2>
          <div className="work-dashboard__quick-grid">
            <QuickBtn label="고객 등록" path={workDashboardLinks.quickCustomerRegister} enabled={nav(workDashboardLinks.quickCustomerRegister)} />
            <QuickBtn label="상담 기록" path={workDashboardLinks.recentConsultations} enabled={nav(workDashboardLinks.recentConsultations)} />
            <QuickBtn label="청구하기" path={workDashboardLinks.quickClaimNew} enabled={nav(workDashboardLinks.quickClaimNew)} />
            <QuickBtn label="문자 발송" path={workDashboardLinks.quickSms} enabled={nav(workDashboardLinks.quickSms)} />
            
          </div>
        </section>
      ) : null}

      <div className="work-dashboard__panels">
        {flags.schedulePanels ? (
          <>
            <Panel
              title="오늘의 일정"
              href={todayYmd ? workDashboardLinks.scheduleTodayAll(todayYmd) : undefined}
              enabled={todayYmd ? nav(workDashboardLinks.scheduleTodayAll(todayYmd)) : false}
              loading={loading}
            >
              {!scheduleList?.items?.length ? <EmptyRow text="오늘 예정된 일정이 없습니다." /> : null}
              <ul className="work-dashboard__list">
                {scheduleList?.items?.map((item) => (
                  <li key={item.id} className="work-dashboard__list-row">
                    <span className="work-dashboard__list-time">{scheduleItemTimeLabel(item.startAt, item.allDay)}</span>
                    <div className="work-dashboard__list-body">
                      <p className="work-dashboard__list-title">{item.title}</p>
                      {item.customerName ? <p className="work-dashboard__list-meta">{item.customerName}</p> : null}
                    </div>
                    <span className="work-dashboard__badge work-dashboard__badge--muted">{item.status || '예정'}</span>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="오늘 할 일" href={workDashboardLinks.todosTodayAll} enabled={nav(workDashboardLinks.todosTodayAll)} loading={loading}>
              {!todosList?.items?.length ? <EmptyRow text="오늘 마감 할 일이 없습니다." /> : null}
              <ul className="work-dashboard__list">
                {todosList?.items?.map((item) => {
                  const badge = todoStatusBadge(item.status, todayYmd, todayYmd)
                  return (
                    <li key={item.id} className="work-dashboard__list-row work-dashboard__list-row--todo">
                      <span className="work-dashboard__checkbox" aria-hidden="true" />
                      <div className="work-dashboard__list-body">
                        <p className="work-dashboard__list-title">{item.title}</p>
                        {item.customerName ? <p className="work-dashboard__list-meta">{item.customerName}</p> : null}
                      </div>
                      <span className={`work-dashboard__badge work-dashboard__badge--${badge.tone}`}>{badge.label}</span>
                    </li>
                  )
                })}
              </ul>
            </Panel>
          </>
        ) : null}

        {flags.claimPanels ? (
          <Panel title="보험금 청구" href={workDashboardLinks.insuranceClaimDrafts} enabled={nav(workDashboardLinks.insuranceClaimDrafts)} loading={loading}>
            <SummaryRow label="신규 접수" count={claims?.newIntake} unit="건" href={workDashboardLinks.insuranceClaimNewIntake} enabled={nav(workDashboardLinks.insuranceClaimNewIntake)} />
            <SummaryRow label="처리 중" count={claims?.processing} unit="건" href={workDashboardLinks.insuranceClaimProcessing} enabled={nav(workDashboardLinks.insuranceClaimProcessing)} />
            <SummaryRow label="작성 중" count={claims?.drafts} unit="건" href={workDashboardLinks.insuranceClaimDrafts} enabled={nav(workDashboardLinks.insuranceClaimDrafts)} />
          </Panel>
        ) : null}

        {flags.consultations ? (
          <Panel title="최근 고객 상담" href={workDashboardLinks.recentConsultations} enabled={nav(workDashboardLinks.recentConsultations)} loading={loading}>
            {!consultations?.items?.length ? <EmptyRow text="최근 상담 기록이 없습니다." /> : null}
            <ul className="work-dashboard__list">
              {consultations?.items?.map((item) => {
                const path = workDashboardLinks.consultationDetail(item.customerId)
                const enabled = nav(path)
                return (
                  <li key={item.id} className="work-dashboard__list-row work-dashboard__list-row--consult">
                    <div className="work-dashboard__list-body">
                      <p className="work-dashboard__list-title">
                        {joinBulletLabelParts(item.customerName, item.summary || '상담')}
                      </p>
                      {item.consultationDate ? <p className="work-dashboard__list-meta">{shortDate(item.consultationDate)}</p> : null}
                    </div>
                    {enabled ? (
                      <Link to={path} className="work-dashboard__text-btn work-dashboard__text-btn--link">
                        보기
                      </Link>
                    ) : (
                      <span className="work-dashboard__text-btn work-dashboard__text-btn--disabled">보기</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </Panel>
        ) : null}
        {flags.customerAlerts ? (
          <Panel title="고객 관리 알림" href={workDashboardLinks.customersAll} enabled={nav(workDashboardLinks.customersAll)} loading={loading}>
            <SummaryRow label="오늘 생일" count={alerts?.birthdayToday} unit="명" href={workDashboardLinks.birthdayToday} enabled={nav(workDashboardLinks.birthdayToday)} />
            <SummaryRow
              label="30일 내 상령일"
              count={alerts?.ageWithin30}
              unit="명"
              href={ageWithin30Href ?? '/notifications/all?type=insurance_age_date'}
              enabled={Boolean(ageWithin30Href && nav(ageWithin30Href))}
              unavailable={sectionFailed('customerAlerts')}
            />
            <SummaryRow
              label="30일 내 보험 만기"
              count={alerts?.expiryWithin30}
              unit="명"
              href={expiryWithin30Href ?? '/notifications/all?type=car_expiry'}
              enabled={Boolean(expiryWithin30Href && nav(expiryWithin30Href))}
              unavailable={sectionFailed('customerAlerts')}
            />
          </Panel>
        ) : null}

        {flags.insurerNews ? (
          <Panel title="최신 원수사 소식지" href={workDashboardLinks.insurerNewsAll} enabled={nav(workDashboardLinks.insurerNewsAll)} loading={loading}>
            {!insurerNews?.items?.length ? <EmptyRow text="표시할 소식지가 없습니다." /> : null}
            <ul className="work-dashboard__news-list">
              {insurerNews?.items?.map((item) => (
                <li key={item.id} className="work-dashboard__news-row">
                  <div>
                    <p className="work-dashboard__news-title">
                      {joinBulletLabelParts(item.companyLabel, item.title)}
                    </p>
                    <p className="work-dashboard__news-date">{item.dateLabel}</p>
                  </div>
                  {item.isNew ? <span className="work-dashboard__badge work-dashboard__badge--new">NEW</span> : null}
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {flags.gaNotices ? (
          <Panel title="GA·지점 공지" href={gaNoticesHref ?? undefined} enabled={Boolean(gaNoticesHref && nav(gaNoticesHref))} loading={loading}>
            {!gaNotices?.items?.length ? <EmptyRow text="게시된 공지가 없습니다." /> : null}
            <ul className="work-dashboard__news-list">
              {gaNotices?.items?.map((item) => (
                <li key={item.id} className="work-dashboard__news-row">
                  <div>
                    <p className="work-dashboard__news-title">{item.title}</p>
                    <p className="work-dashboard__news-date">{item.dateLabel}</p>
                  </div>
                  {item.isNew ? <span className="work-dashboard__badge work-dashboard__badge--new">NEW</span> : null}
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {flags.customerAppSms ? (
          <Panel title="고객앱·문자" href={workDashboardLinks.quickSms} enabled={nav(workDashboardLinks.quickSms)} loading={loading}>
            <SummaryRow label="읽지 않은 고객 메시지" count={appSms?.unreadCustomerMessages} unit="건" href={workDashboardLinks.unreadCustomerMessages} enabled={nav(workDashboardLinks.unreadCustomerMessages)} />
            <SummaryRow label="예약 문자" count={appSms?.scheduledSms} unit="건" href={workDashboardLinks.scheduledSms} enabled={nav(workDashboardLinks.scheduledSms)} />
            <SmsBalanceRow
              label="문자 잔액"
              action={
                <FormButton
                  htmlType="button"
                  variant="secondary"
                  size="sm"
                  className="work-dashboard__text-btn"
                  onClick={onSmsBalanceClick}
                  disabled={!nav(workDashboardLinks.smsBalance)}
                >
                  조회하기
                </FormButton>
              }
            />
          </Panel>
        ) : null}

        
      </div>
    </div>
  )
}

function QuickBtn({ label, path, enabled }: { label: string; path: string; enabled: boolean }) {
  if (!enabled) {
    return (
      <span className="work-dashboard__quick-btn work-dashboard__quick-btn--disabled" aria-disabled="true">
        <DashboardIcon title={label} />{label}
      </span>
    )
  }
  return (
    <Link to={path} className="work-dashboard__quick-btn">
      <DashboardIcon title={label} />{label}
    </Link>
  )
}

function Panel({
  title,
  href,
  enabled,
  loading,
  children,
}: {
  title: string
  href?: string
  enabled: boolean
  loading: boolean
  children: ReactNode
}) {
  return (
    <section className="work-dashboard__panel" style={{ borderColor: accent(title)[2] }} aria-busy={loading || undefined}>
      <div className="work-dashboard__panel-head">
        <h3 className="work-dashboard__panel-title"><DashboardIcon title={title} />{title}</h3>
        {enabled && href ? (
          <Link to={href} className="work-dashboard__panel-link">
            전체 보기 ›
          </Link>
        ) : null}
      </div>
      <div className="work-dashboard__panel-body" data-claims={title === "보험금 청구" || undefined}>{children}</div>
    </section>
  )
}

function SummaryRow({
  label,
  count,
  unit,
  href,
  enabled,
  unavailable,
}: {
  label: string
  count?: number
  unit: string
  href: string
  enabled: boolean
  unavailable?: boolean
}) {
  const text = (
    <span className="work-dashboard__summary-label">
      {label}{' '}
      <strong className="work-dashboard__summary-count">
        {unavailable ? formatCount(null, unit) : formatCount(count, unit)}
      </strong>
    </span>
  )
  if (enabled) {
    return (
      <Link to={href} className="work-dashboard__summary-row">
        {text}
      </Link>
    )
  }
  return <div className="work-dashboard__summary-row">{text}</div>
}

function SmsBalanceRow({ label, action }: { label: string; action: ReactNode }) {
  return (
    <div className="work-dashboard__summary-row work-dashboard__summary-row--between">
      <span className="work-dashboard__summary-label">{label}</span>
      {action}
    </div>
  )
}

function EmptyRow({ text }: { text: string }) {
  return <p className="work-dashboard__empty">{text}</p>
}
function shortDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' })
}

const accents: Record<string, string[]> = {
  "고객 등록": [
    "#078452",
    "#dff7eb",
    "#91d8b8",
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M19 8v6m-3-3h6"
  ],
  "상담 기록": [
    "#087fd3",
    "#e4f3ff",
    "#a6cff8",
    "M21 11a9 9 0 0 1-12 8.5L3 21l1.6-5A9 9 0 1 1 21 11 M8 11h.1M12 11h.1M16 11h.1"
  ],
  "청구하기": [
    "#c96510",
    "#fff0de",
    "#f3c28e",
    "M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2 M8 8h8M8 12h6M8 16h4"
  ],
  "문자 발송": [
    "#7743c3",
    "#f0e8ff",
    "#c8aff6",
    "M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2 M2 6l10 7L22 6"
  ],
  "오늘의 일정": [
    "#087fd3",
    "#e4f3ff",
    "#a6cff8",
    "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M7 3v4m10-4v4M3 10h18"
  ],
  "오늘 할 일": [
    "#c96510",
    "#fff0de",
    "#f3c28e",
    "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2 M7 12l3 3 7-7"
  ],
  "보험금 청구": [
    "#7743c3",
    "#f0e8ff",
    "#c8aff6",
    "M12 2L3 6v5q0 7 9 11 9-4 9-11V6Z"
  ],
  "최근 고객 상담": [
    "#078452",
    "#dff7eb",
    "#91d8b8",
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M16 3q6 4 0 8M18 15q4 1 4 6"
  ]
}
function accent(title: string) {
  return accents[title] ?? accents[({'고객 관리 알림':'고객 등록','고객앱·문자':'문자 발송','GA·지점 공지':'상담 기록'} as Record<string,string>)[title] ?? '청구하기']
}

function DashboardIcon({ title }: { title: string }) {
  const [color, backgroundColor,, path] = accent(title)
  return <span className="work-dashboard__icon" style={{ color, backgroundColor }} aria-hidden="true">
    <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
  </span>
}
