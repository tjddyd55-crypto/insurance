/** 카드·패널 클릭 시 이동 URL (react-router path + search) */

import { addDaysYmd } from '../../../schedule/domain/scheduleRange'

export const workDashboardLinks = {
  todosToday: '/todos?quick=today&status=pending',
  todosTodayAll: '/todos?quick=today&status=pending',
  scheduleToday: (todayYmd: string) => `/schedule/day?date=${encodeURIComponent(todayYmd)}`,
  scheduleTodayAll: (todayYmd: string) => `/schedule/day?date=${encodeURIComponent(todayYmd)}`,
  claimRequestsNew: '/claim-requests?claimTab=inbox&status=requested',
  unreadNewsletters: '/notifications?status=unread&newsletter=1',
  customersAll: '/customers?contractStatus=ALL',
  customersContracted: '/customers',
  customersUncontracted: '/customers?contractStatus=UNCONTRACTED',
  customersAppLinked: '/customers?contractStatus=ALL&appLinked=1',
  quickCustomerRegister: '/customers?mode=create',
  quickClaimNew: '/insurance-claim/new',
  quickSms: '/sms',
  quickScheduleNew: '/schedule/day?new=1',
  insuranceClaimNewIntake: '/claim-requests?claimTab=inbox&status=requested',
  insuranceClaimProcessing: '/claim-requests?claimTab=inbox&status=processing',
  insuranceClaimDrafts: '/insurance-claim/requests?status=draft',
  birthdayToday: '/customers?contractStatus=ALL&birthdayToday=1',
  insurerNewsAll: '/portal/newsletters',
  unreadCustomerMessages: '/claim-requests?claimTab=news-all',
  scheduledSms: '/sms/scheduled',
  smsBalance: '/sms/settings',
  recentConsultations: '/customers',
  consultationDetail: (customerId: number) => `/customers/${customerId}/consultations`,
} as const

export function reminderListHref(type: string, fromYmd: string, toYmd: string): string {
  const q = new URLSearchParams({ type, from: fromYmd, to: toYmd })
  return `/notifications/all?${q.toString()}`
}

export function reminderWithin30Href(type: string, todayYmd: string): string {
  const toYmd = addDaysYmd(todayYmd, 30)
  return reminderListHref(type, todayYmd, toYmd)
}

/** 공지 전체 보기 — 관리 화면에 들어갈 수 있는 역할만 링크를 반환한다. */
export function gaNoticesListHref(role: string | undefined): string | null {
  const r = String(role ?? '').trim()
  if (r === 'GA_ADMIN') {
    return '/ga-admin/notices'
  }
  if (r === 'SUPER_ADMIN') {
    return '/admin/notices'
  }
  return null
}