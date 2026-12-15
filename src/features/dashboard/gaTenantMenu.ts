/**
 * GA 테넌트 대시보드 메뉴.
 * - USER: CRM 업무 메뉴
 * - GA_ADMIN: 관리 전용 메뉴 (CRM 미포함)
 * - GA_STAFF: 업무편의(교육일정 · 연락처 조회) · 원수사 연락처 관리 · 공유 계정 · 문의/기능요청 (gaStaffPathPolicy SSOT)
 * - INSURER_MANAGER / LOSS_ADJUSTER: 채널 전용 메뉴
 */

import { isAllowedForExpiredFrontend } from '../subscription/expiredAllowlist'
import { canAccessContractSignatureAdminConsole } from '../contracts/testConsole/contractSignatureTestConsoleFlags'
import {
  canUseInsuranceClaimAdminRoutes,
  canUseNewsletterBoardAdminRoutes,
  canUsePdfTemplateAdminRoutes,
} from '../auth/roleGuards'
import { applyEntitlementMenuBadges } from '../entitlements/applyEntitlementMenuBadges'
import { isGaMemberUser, type FeatureAccessContext } from '../entitlements/featureEntitlementPolicy'
import { buildNewsletterBoardViewPath } from '../insurer-news/utils/newsletterBoardMenuLinks'
import {
  isInsuranceBillingEnforceAccessClient,
  isInsuranceBillingEnabledClient,
} from '../insurance-billing/insuranceBillingConfig'
import { buildDynamicNewsletterBoardMenuEntries, buildLossAdjusterPortalMenuEntry, partitionNewsletterBoardsForMenu } from '../insurer-news/utils/newsletterBoardMenuLinks'
import type { DynamicNewsletterBoardMenuItem } from '../insurer-news/utils/newsletterBoardMenuLinks'
import { isBillingUiVisibleForUser } from '../billing/storeReviewBillingAccess'
import { isAiFeatureVisible } from '../ai-secretary/config/aiSecretaryUserUiGate'
import { readScheduleLastView, scheduleViewPath } from '../schedule/domain/scheduleLastView'

export type { DynamicNewsletterBoardMenuItem }

/**
 * 일반 USER 앱 메뉴 노출 게이트.
 * 라우트·API·페이지는 유지하고, 대시보드/사이드바/드로어 메뉴 노출만 제어한다.
 * 대분류와 고객관리 하위는 별도 플래그로 분리한다.
 */
export const USER_MENU_FEATURE_FLAGS = {
  /** 대분류 「전자서명」(발송·발송내역) */
  topLevelElectronicSignature: false,
  /** 대분류 「청구하기」(신규 청구·청구내역·고객 앱 접수) */
  topLevelInsuranceClaim: true,
  /** 고객관리 > 고객소식지 */
  customerManagementNewsletter: true,
  /** 고객관리 > 청구관리 */
  customerManagementClaim: true,
} as const

export type GaTenantMenuItem = { label: string; path: string }

/**
 * USER 「고객 상담」 대분류.
 * 하위는 이미 구현된 라우트만 연결한다. 기능 코드를 복제하지 않는다.
 *
 * 하위 라벨은 정확히 두 개다.
 * - 내 바인더: `/personal-binders` (개발 중인 바인더. 업무편의에서 이동, URL 유지)
 * - 시뮬레이션: `/coverage-simulator` 시나리오 목록(시작 화면).
 *   화면 안 제목은 기존 「보장 시뮬레이션」을 유지한다. 별도 「보장 분석」 메뉴는 없다.
 */
export const CUSTOMER_CONSULTING_SECTION_LABEL = '고객 상담'

export const PERSONAL_BINDER_MENU_ITEM = {
  label: '내 바인더',
  path: '/personal-binders',
} as const

export const SHARED_BINDER_MENU_ITEM = {
  label: '공유 바인더',
  path: '/personal-binders/shared',
} as const

export const COVERAGE_SIMULATION_MENU_ITEM = {
  label: '시뮬레이션',
  path: '/coverage-simulator',
} as const

/** 일반 설계사(USER) 전역 네비 AI 비서 진입 */
export const AI_SECRETARY_MENU_ITEM = {
  label: 'AI 비서',
  path: '/ai-assistant',
} as const

/**
 * 대시보드·사이드바·드로어 공용 메뉴 엔트리.
 *
 * 엔트리 종류:
 *  - `link`     : 실제 이동 가능한 메뉴 항목. `disabled`/`preparing` 조합으로 비활성도 표현.
 *                 `badge` 는 우측에 붙는 짧은 라벨(예: "개발중") — UI 토큰일 뿐, 동작 분기 아님.
 *  - `divider`  : 텍스트 없는 얇은 구분선. 호출처별로 렌더 생략 가능(예: 모바일 드로어 무시).
 *  - `section`  : **텍스트 라벨 있는 그룹 헤더**. "고객관리 / 소식지 / 팀관리 …" 같은
 *                 카테고리를 사용자에게 명시적으로 보여줄 때 사용.
 *                 (divider 와 분리한 이유: 의미가 달라 호환성·UI 선택 폭이 더 넓어진다.)
 */
export type GaTenantDashboardMenuEntry =
  | {
      type: 'link'
      label: string
      path: string
      directTopLevel?: boolean
      disabled?: boolean
      /** true: 페이지 이동 없이 준비중 안내만 (path는 플레이스홀더) */
      preparing?: boolean
      /** "개발중" / "유료" / "GA 전용" 등 항목 옆 배지 라벨(정보 전용). */
      badge?: string
      /** entitlement 정책으로 접근 제한되는 항목 — path 는 유지하고 badge 로 표시 */
      entitlementBlocked?: boolean
      entitlementReason?: 'paid_required' | 'ga_required' | null
      featureKey?: string
    }
  | { type: 'divider' }
  | { type: 'section'; label: string }

/** @deprecated 대시보드는 buildGaTenantDashboardMenu 사용 */
export const GA_TENANT_ESSENTIAL_MENU: GaTenantMenuItem[] = [
  { label: '고객관리', path: '/customers' },
  { label: '원수사 연락처 조회', path: '/insurance/contacts' },
  { label: '원수사 소식지', path: '/portal/newsletters' },
  { label: '추가기능 요청하기', path: '/feature-request' },
  { label: '계정 초기화', path: '/account/reset' },
]

/** 원수사 담당자 — 본인 회사 소식지 */
export const INSURER_MANAGER_MENU: GaTenantMenuItem[] = [
  { label: '원수사 소식지 조회', path: '/insurer/news' },
  { label: '원수사 소식지 업로드', path: '/insurer/news/upload' },
]

/** 손해사정사 담당자 — 본인 회사 뉴스 */
export const LOSS_ADJUSTER_MENU: GaTenantMenuItem[] = [
  { label: '손해사정사 뉴스 조회', path: '/adjuster/news' },
  { label: '손해사정사 뉴스 업로드', path: '/adjuster/news/upload' },
]

const educationScheduleMenuItem = { label: '교육일정', path: '/education-schedule' } as const
const insurerContactsMenuItem = { label: '원수사 연락처', path: '/insurance/contacts' } as const
const staffInsurerContactsViewItem = { label: '원수사 연락처', path: '/insurance/contacts' } as const

const GA_INSURER_NEWS_MENU: GaTenantMenuItem[] = [
  { label: '조회', path: '/portal/newsletters' },
  { label: '등록', path: '/portal/newsletters/upload' },
]

/** GA_STAFF 전용 — gaStaffPathPolicy.GA_STAFF_ALLOWED_PATH_PREFIXES 와 동일 path */
export const GA_STAFF_MENU: GaTenantMenuItem[] = [
  educationScheduleMenuItem,
  staffInsurerContactsViewItem,
  { label: '공유 계정 관리', path: '/insurance/account-credentials/shared' },
  { label: '문의 / 기능 요청', path: '/feature-request' },
]

/** @deprecated 호환용 */
export const BASE_GA_MENU: GaTenantMenuItem[] = []

/**
 * 대시보드 GA 메뉴 (USER / GA_ADMIN).
 *
 * ## 구조 — 카테고리 섹션 (USER/GA_ADMIN 공통)
 *
 *   1. 할일 및 알림 · 오늘의 TA · 할일 · 일정 관리 · 메모 · 알림
 *   2. 고객관리 · 고객리스트 · 고객소식지 · 청구관리
 *   3. 고객 상담 · 내 바인더 · 시뮬레이션 (`/coverage-simulator` 시작 화면, URL 유지)
 *   4. 소식지 · 원수사소식지 · 손해사정사 소식지 · 세무사 소식지(개발중 플레이스홀더, 요구 목록에 없어서도 기존 연결 유지)
 *   5. 신청서 · 신청서 작성 · 신청서 작성내역
 *   6. 전자서명(USER 한정) · 전자서명 발송 · 전자서명 발송내역 — inject via buildGaTenantDashboardMenu 옵션
 *   7. 팀관리 · 팀원리스트 · 팀 게시판 · 팀 자료 · (팀 관리 — 오너만, `/team/files` 뒤 주입)
 *   8. 업무편의 · 교육일정 · 원수사 연락처 · 문자 발송 · 계정관리 · 설계사이트
 *   9. 내정보 · 내 저장공간 · 내정보관리 · 서비스 연동 · 문의요청
 *   — 레거시 자동차 전용 허브(`/application` 메뉴 노출 등) 규칙 기존대로.
 *
 * ## 배지 / 비활성 정책
 *
 * "개발중" 으로 표기되는 항목은 `disabled: true` + `badge: '개발중'` 조합을 쓴다.
 *  - `disabled`: 클릭·네비게이션을 막는다 (렌더 측 책임).
 *  - `badge`   : UI 에 옆에 표기되는 라벨(정보 전용).
 *  - `preparing` 은 **사용하지 않는다** — 과거엔 "준비중 모달" 을 띄우는 용도였으나
 *    신규 정책은 "클릭 비활성 + 배지 표기" 로 통일(사용자 요청).
 *
 * ## 수정 가이드
 *
 *  - 새 메뉴는 해당 섹션 배열에 엔트리 추가 → 자동으로 모든 호출처에 반영된다.
 *  - 새 섹션 추가 시 `{ type: 'section', label }` 으로 시작해 하위 링크를 이어 붙인다.
 *  - 조건부 노출(예: 영진에셋 전용) 은 섹션 단위가 아닌 개별 링크 단위로 판단한다.
 *    섹션은 항상 노출하되, 내부 항목이 비어 보여도 "준비 중" 이 자연스럽게 드러나도록 한다.
 */
type BuildGaTenantDashboardMenuOptions = {
  /** USER 역할에게만 신청서 아래 「전자서명」 대분류 블록을 붙인다. */
  includeUserContractSignatures?: boolean
  /** 고객관리 하위 「고객소식지」 */
  includeCustomerManagementNewsletter?: boolean
  /** 고객관리 하위 「청구관리」 */
  includeCustomerManagementClaim?: boolean
  /** USER 전용 대분류 「청구하기」 */
  includeTopLevelInsuranceClaim?: boolean
  /** GA_ADMIN 전용 — 업무편의에 「공유 계정관리」(스태프 열람) 노출 */
  includeSharedAccountManagement?: boolean
  dynamicNewsletterBoards?: DynamicNewsletterBoardMenuItem[]
  /** 동적 소식지 조회/업로드 메뉴 정책용 역할 */
  menuRole?: string
}

export function buildGaTenantDashboardMenu(
  gaCode: string | undefined,
  gaName: string | undefined,
  options: BuildGaTenantDashboardMenuOptions = {},
): GaTenantDashboardMenuEntry[] {
  const {
    includeUserContractSignatures = false,
    includeCustomerManagementNewsletter = false,
    includeCustomerManagementClaim = false,
    includeTopLevelInsuranceClaim = false,
    includeSharedAccountManagement = false,
    dynamicNewsletterBoards = [],
    menuRole,
  } = options

  const { lossAdjuster, dynamicBoards } = partitionNewsletterBoardsForMenu(dynamicNewsletterBoards)
  // 보드 목록 로딩 전([]): 기본 메뉴 유지. 로딩 후 비활성/미포함이면 숨김.
  const lossAdjusterMenuEntry = buildLossAdjusterPortalMenuEntry(lossAdjuster)

  const isUserMenu = menuRole === 'USER'
  const workConvenienceLinks: GaTenantDashboardMenuEntry[] = [
    { type: 'link', label: insurerContactsMenuItem.label, path: insurerContactsMenuItem.path },
    ...(!isUserMenu ? [{ type: 'link' as const, label: '문자 발송', path: '/sms/send' }] : []),
    { type: 'link', label: isUserMenu ? '보험사 계정관리' : '계정관리', path: '/insurance/account-credentials' },
    ...(includeSharedAccountManagement
      ? [
          {
            type: 'link' as const,
            label: '공유 계정관리',
            path: '/insurance/account-credentials/shared',
          },
        ]
      : []),
    { type: 'link', label: '설계사이트', path: '/insurance/insurer-sites' },
    ...(isUserMenu ? [{ type: 'link' as const, label: '카드 수납', path: '/premium-payments' }] : []),
    ...(isUserMenu ? [{ type: 'link' as const, label: '자료 공유', path: '/material-shares' }] : []),
  ]

  void gaName

  // 신청서 라우트와 기능은 유지하고 USER 메뉴에서만 숨긴다.

  const userContractSignatures: GaTenantDashboardMenuEntry[] = [
    { type: 'section', label: '전자서명' },
    {
      type: 'link',
      label: CONTRACT_SIGNATURE_USER_SEND.label,
      path: CONTRACT_SIGNATURE_USER_SEND.path,
    },
    {
      type: 'link',
      label: CONTRACT_SIGNATURE_USER_HISTORY.label,
      path: CONTRACT_SIGNATURE_USER_HISTORY.path,
    },
  ]

  const customerManagementLinks: GaTenantDashboardMenuEntry[] = [
    { type: 'link', label: isUserMenu ? '계약고객' : '고객리스트', path: '/customers' },
    ...(isUserMenu
      ? [{ type: 'link' as const, label: '미계약고객', path: '/customers?contractStatus=UNCONTRACTED' }]
      : []),
    { type: 'link', label: '고객 지도', path: '/customers/map' },
    ...(!isUserMenu ? [{ type: 'link' as const, label: '카드 수납', path: '/premium-payments' }] : []),
  ]
  if (includeCustomerManagementNewsletter) {
    customerManagementLinks.push({
      type: 'link',
      label: '고객소식지',
      path: '/claim-requests?claimTab=news-all',
    })
  }
  if (includeCustomerManagementClaim && (!isUserMenu || !includeTopLevelInsuranceClaim)) {
    customerManagementLinks.push({ type: 'link', label: '청구관리', path: '/claim-requests' })
  }

  const insuranceClaimMenu: GaTenantDashboardMenuEntry[] = includeTopLevelInsuranceClaim
    ? isUserMenu
      ? [{ type: 'link', label: '청구하기', path: INSURANCE_CLAIM_NEW_MENU.path, directTopLevel: true }]
      : [
        { type: 'section', label: '청구하기' },
        { type: 'link', label: INSURANCE_CLAIM_NEW_MENU.label, path: INSURANCE_CLAIM_NEW_MENU.path },
        { type: 'link', label: INSURANCE_CLAIM_HISTORY_MENU.label, path: INSURANCE_CLAIM_HISTORY_MENU.path },
        {
          type: 'link',
          label: INSURANCE_CLAIM_APP_INBOX_MENU.label,
          path: INSURANCE_CLAIM_APP_INBOX_MENU.path,
        },
      ]
    : []

  return [
    { type: 'section', label: isUserMenu ? '일정관리' : '할일 및 알림' },
    ...(isUserMenu ? [{ type: 'link' as const, label: '일정관리', path: scheduleViewPath(readScheduleLastView() ?? 'month') }] : []),
    { type: 'link', label: '오늘의 TA', path: '/ta-call' },
    { type: 'link', label: '할일', path: '/todos' },
    ...(!isUserMenu ? [
      { type: 'link' as const, label: '일정 관리', path: scheduleViewPath(readScheduleLastView() ?? 'month') },
      { type: 'link' as const, label: '메모', path: '/memo' },
    ] : []),
    { type: 'link', label: '알림', path: '/notifications' },
    ...(isUserMenu && isGaMemberUser({ gaCode, gaName }) ? itemsToEntries([educationScheduleMenuItem]) : []),

    { type: 'section', label: '고객관리' },
    ...customerManagementLinks,

    { type: 'section', label: CUSTOMER_CONSULTING_SECTION_LABEL },
    {
      type: 'link',
      label: PERSONAL_BINDER_MENU_ITEM.label,
      path: PERSONAL_BINDER_MENU_ITEM.path,
    },
    {
      type: 'link',
      label: SHARED_BINDER_MENU_ITEM.label,
      path: SHARED_BINDER_MENU_ITEM.path,
    },
    {
      type: 'link',
      label: COVERAGE_SIMULATION_MENU_ITEM.label,
      path: COVERAGE_SIMULATION_MENU_ITEM.path,
    },
    ...(menuRole === 'USER'
      ? ([
          { type: 'link' as const, label: '모바일 명함', path: '/profile/mobile-card' },
          { type: 'link' as const, label: '상담 신청', path: '/consultation-leads' },
        ] as const)
      : []),


    { type: 'section', label: '소식지' },
    { type: 'link', label: '원수사소식지', path: '/portal/newsletters' },
    ...(lossAdjusterMenuEntry ? [lossAdjusterMenuEntry] : []),
    ...buildDynamicNewsletterBoardMenuEntries(dynamicBoards, menuRole),

    ...(!isUserMenu ? [
      { type: 'section' as const, label: '신청서' },
      { type: 'link' as const, label: '신청서 작성', path: '/application/documents' },
      { type: 'link' as const, label: '신청서 작성내역', path: '/application/documents/history' },
    ] : []),
    ...insuranceClaimMenu,

    ...(isUserMenu ? [
      { type: 'link' as const, label: '문자 발송', path: '/sms/send', directTopLevel: true },
      { type: 'link' as const, label: '메모', path: '/memo', directTopLevel: true },
    ] : []),

    ...(includeUserContractSignatures ? userContractSignatures : []),

    { type: 'section', label: '팀관리' },
    { type: 'link', label: '팀원리스트', path: '/team/members' },
    { type: 'link', label: '팀 게시판', path: '/team/posts' },
    { type: 'link', label: '팀 자료', path: '/team/files' },

    { type: 'section', label: '업무편의' },
    ...workConvenienceLinks,

    { type: 'section', label: '내정보' },
    { type: 'link', label: '내 저장공간', path: '/storage' },
    { type: 'link', label: '내정보관리', path: '/profile' },
    { type: 'link', label: '서비스 연동', path: '/service-integrations' },
    ...(isBillingUiVisibleForUser({ gaCode })
      ? ([{ type: 'link', label: '구독 및 결제', path: '/billing/checkout' }] as const)
      : []),
    { type: 'link', label: '문의요청', path: '/feature-request' },
  ]
}

/**
 * 세션(= 로그인 유저)에 해당하는 앱 전역 메뉴.
 *
 * ## 단일 진실 원천
 *
 * 이 함수는 세 호출처에서 공유된다. 호출처 세 곳이 **정확히 같은 메뉴 리스트** 를
 * 반환하도록 보장해서 "대시보드 vs 햄버거 드로어 vs PC 사이드바" 사이의 메뉴
 * 불일치를 구조적으로 제거한다.
 *
 *   1. `DashboardPage`              — 메뉴 카드 그리드 (로그인 직후 홈 화면)
 *   2. `AppWorkspaceLayoutMobileShell` — 모바일 햄버거 드로어
 *   3. `AppWorkspaceLayoutPCShell`     — PC 좌측 사이드바
 *
 * 과거엔 세 곳이 각자 유사한 로직을 직접 구현하고 있어서 "대시보드에는 있는데
 * 햄버거에는 없다" 같은 불일치가 쉽게 발생했다. 메뉴가 늘어나거나 정렬이
 * 바뀔 때 모든 호출처가 자동 동기화되도록 이 함수로 통합한다.
 *
 * ## 옵션
 *
 *  - `teamMenuManageVisible`: 팀 소유자 여부.
 *      - `true` 면 `/team/files` 바로 다음에 "팀 관리" 를 주입.
 *      - 자리를 고정해 사이드바·대시보드·드로어 모두 같은 위치에 나타나게 한다.
 *
 * ## 반환 타입
 *
 * `GaTenantDashboardMenuEntry[]` — divider 포함. 렌더 측이 divider 를 표시할지
 * 여부를 결정한다 (예: 모바일 드로어는 divider 를 일괄 무시).
 */
export type AppMenuBuildOptions = {
  teamMenuManageVisible?: boolean
  dynamicNewsletterBoards?: DynamicNewsletterBoardMenuItem[]
  /**
   * 구독 만료(EXPIRED) 유저에게만 메뉴를 화이트리스트 정책으로 필터링한다.
   * EXPIRED_ALLOW_FRONTEND_PATHS 에 해당하지 않는 링크는 제거되고,
   * 결과적으로 고립된 divider 는 자동 정리된다.
   *
   * 서버의 enforceActiveSubscription 과 동일한 경계를 메뉴 레벨에서 선제적으로
   * 적용해 "보이는데 들어가면 403" 이라는 UX 불일치를 없앤다.
   */
  subscriptionExpired?: boolean
  /** 결제/쿠폰 이용권 활성 — 미전달 시 billing enforce OFF 이면 true */
  hasActivePaidAccess?: boolean
}

function buildNewsletterBoardScopeHints(
  boards: DynamicNewsletterBoardMenuItem[] = [],
): { path: string; boardScope: string | null }[] {
  return boards
    .filter((board) => board.slug.trim())
    .map((board) => ({
      path: buildNewsletterBoardViewPath(board.slug),
      boardScope: board.boardScope ?? null,
    }))
}

function applyEntitlementBadgesForSession(
  entries: GaTenantDashboardMenuEntry[],
  gaCode: string | undefined,
  gaName: string | undefined,
  options: AppMenuBuildOptions,
): GaTenantDashboardMenuEntry[] {
  const billingEnforced =
    isInsuranceBillingEnabledClient() && isInsuranceBillingEnforceAccessClient()
  const ctx: FeatureAccessContext = {
    hasActivePaidAccess: billingEnforced
      ? options.hasActivePaidAccess === true
      : true,
    isGaMember: isGaMemberUser({ gaCode, gaName }),
  }
  return applyEntitlementMenuBadges(
    entries,
    ctx,
    buildNewsletterBoardScopeHints(options.dynamicNewsletterBoards),
  )
}

const AUDIT_LOG_ENTRY: GaTenantMenuItem = { label: '보안 감사 로그', path: '/admin/audit-logs' }

const AI_ASSISTANT_TOOLS_ENTRY: GaTenantMenuItem = {
  label: '기능 연결 현황',
  path: '/admin/ai-assistant/tools',
}

const CONTRACT_SIGNATURE_USER_SEND: GaTenantMenuItem = {
  label: '전자서명 발송',
  path: '/contracts/signatures/send',
}

const CONTRACT_SIGNATURE_USER_HISTORY: GaTenantMenuItem = {
  label: '전자서명 발송내역',
  path: '/contracts/signatures/history',
}

const CONTRACT_SIGNATURE_ADMIN_MENU: GaTenantMenuItem = {
  label: '전자서명 템플릿 관리',
  path: '/admin/contract-signatures',
}

const PDF_TEMPLATE_ADMIN_MENU: GaTenantMenuItem = {
  label: 'PDF 문서 템플릿',
  path: '/admin/pdf-templates',
}

const INSURANCE_CLAIM_NEW_MENU: GaTenantMenuItem = {
  label: '신규 청구',
  path: '/insurance-claim/new',
}

const INSURANCE_CLAIM_HISTORY_MENU: GaTenantMenuItem = {
  label: '청구내역',
  path: '/insurance-claim/requests',
}

const INSURANCE_CLAIM_APP_INBOX_MENU: GaTenantMenuItem = {
  label: '고객 앱 접수 청구',
  path: '/claim-requests?claimTab=inbox',
}

const INSURANCE_CLAIM_COMPANY_ADMIN_MENU: GaTenantMenuItem = {
  label: '보험청구 설정',
  path: '/admin/claim/insurance-companies',
}

export function buildGaTenantAdminMenuEntries(role: string | undefined): GaTenantDashboardMenuEntry[] {
  const entries: GaTenantDashboardMenuEntry[] = []
  const documentItems: GaTenantMenuItem[] = []

  if (canUseInsuranceClaimAdminRoutes(role)) {
    entries.push({ type: 'section', label: '보험청구 설정' })
    entries.push({
      type: 'link',
      label: INSURANCE_CLAIM_COMPANY_ADMIN_MENU.label,
      path: INSURANCE_CLAIM_COMPANY_ADMIN_MENU.path,
    })
  }

  if (canUsePdfTemplateAdminRoutes(role)) {
    documentItems.push(PDF_TEMPLATE_ADMIN_MENU)
  }
  const signatureAdmin = contractSignatureAdminMenuIfEnabled(role)
  if (signatureAdmin) {
    documentItems.push(signatureAdmin)
  }
  if (documentItems.length > 0) {
    entries.push({ type: 'section', label: '전자문서 / 서명 관리' })
    entries.push(...itemsToEntries(documentItems))
  }

  if (canUseNewsletterBoardAdminRoutes(role)) {
    const newsletterLabel = role === 'SUPER_ADMIN' ? '소식지 관리' : 'GA전용 소식지 관리'
    entries.push({ type: 'section', label: '공지 / 운영 관리' })
    entries.push({ type: 'link', label: newsletterLabel, path: '/admin/newsletter-boards' })
  }

  return entries
}

/** GA_ADMIN 전용 — GA 허브 + 업무 운영(청구/PDF) 분리 + 감사/프로필 */
function buildGaAdminManagementMenuEntries(): GaTenantDashboardMenuEntry[] {
  const entries: GaTenantDashboardMenuEntry[] = []
  entries.push({ type: 'section', label: 'GA 관리' })
  entries.push({ type: 'link', label: 'GA 관리 허브', path: '/ga-admin/workspace' })
  entries.push({ type: 'link', label: '유저 관리 · 가입 승인', path: '/admin/users' })

  entries.push({ type: 'section', label: '업무 운영' })
  entries.push({ type: 'link', label: '공지사항', path: '/ga-admin/notices' })
  entries.push(...itemsToEntries([educationScheduleMenuItem, insurerContactsMenuItem]))
  entries.push({
    type: 'link',
    label: PDF_TEMPLATE_ADMIN_MENU.label,
    path: PDF_TEMPLATE_ADMIN_MENU.path,
  })
  const signatureAdmin = contractSignatureAdminMenuIfEnabled('GA_ADMIN')
  if (signatureAdmin) {
    entries.push({ type: 'link', label: signatureAdmin.label, path: signatureAdmin.path })
  }

  if (canUseNewsletterBoardAdminRoutes('GA_ADMIN')) {
    entries.push({ type: 'section', label: '소식지 운영' })
    entries.push({ type: 'link', label: 'GA전용 소식지 관리', path: '/admin/newsletter-boards' })
  }
  entries.push({ type: 'section', label: '원수사 소식지' }, ...itemsToEntries(GA_INSURER_NEWS_MENU))

  entries.push(
    { type: 'section', label: '보안 / 감사' },
    { type: 'link', label: AUDIT_LOG_ENTRY.label, path: AUDIT_LOG_ENTRY.path },
    { type: 'section', label: '계정' },
    { type: 'link', label: '계정 설정', path: '/profile' },
  )
  return entries
}

function buildSuperAdminMenuEntries(): GaTenantDashboardMenuEntry[] {
  const entries: GaTenantDashboardMenuEntry[] = []

  entries.push({ type: 'section', label: '사용자 / 조직 관리' })
  entries.push(
    ...itemsToEntries([
      { label: 'GA 관리', path: '/admin/ga' },
      { label: 'GA 그룹 관리', path: '/admin/ga-groups' },
      { label: '유저 관리', path: '/admin/users' },
    ]),
  )

  entries.push({ type: 'section', label: '결제 / 구독 관리' })
  entries.push(...itemsToEntries([{ label: '결제·구독 관리', path: '/admin/billing/manage' }]))

  entries.push({ type: 'section', label: '공지 / 운영 관리' })
  entries.push(
    ...itemsToEntries([
      { label: '공지사항 관리', path: '/admin/notices' },
      educationScheduleMenuItem,
      { label: '문자 / 알림 설정', path: '/admin/message-settings' },
      { label: '자료 공유 설정', path: '/admin/material-share-settings' },
      { label: '소식지 관리', path: '/admin/newsletter-boards' },
      { label: '운영 통계', path: '/admin/analytics' },
      { label: '문의 / 기능 요청 관리', path: '/internal/admin/feature-requests' },
      { label: '프로그램 문의', path: '/internal/admin/program-inquiries' },
    ]),
  )

  const documentItems: GaTenantMenuItem[] = [PDF_TEMPLATE_ADMIN_MENU]
  const signatureAdmin = contractSignatureAdminMenuIfEnabled('SUPER_ADMIN')
  if (signatureAdmin) {
    documentItems.push(signatureAdmin)
  }
  entries.push({ type: 'section', label: '전자문서 / 서명 관리' })
  entries.push(...itemsToEntries(documentItems))

  if (isAiFeatureVisible()) {
    entries.push({ type: 'section', label: 'AI 비서 관리' })
    entries.push(
      ...itemsToEntries([
        { label: AI_ASSISTANT_TOOLS_ENTRY.label, path: AI_ASSISTANT_TOOLS_ENTRY.path },
      ]),
    )
  }

  entries.push({ type: 'section', label: '보험사 / 시스템 설정' })
  entries.push(
    ...itemsToEntries([
      { label: INSURANCE_CLAIM_COMPANY_ADMIN_MENU.label, path: INSURANCE_CLAIM_COMPANY_ADMIN_MENU.path },
      { label: '팩스관리', path: '/admin/claim/fax' },
      { label: '보험사 설계사이트 관리', path: '/admin/insurer-sites' },
      { label: '보험사 설계사이트 (일반·카드)', path: '/insurance/insurer-sites' },
      { label: '보안 감사 로그', path: '/admin/audit-logs' },
    ]),
  )

  return entries
}

function contractSignatureAdminMenuIfEnabled(role: string | undefined): GaTenantMenuItem | null {
  if (!canAccessContractSignatureAdminConsole(role)) {
    return null
  }
  return CONTRACT_SIGNATURE_ADMIN_MENU
}

function itemsToEntries(items: GaTenantMenuItem[]): GaTenantDashboardMenuEntry[] {
  return items.map((item) => ({ type: 'link' as const, label: item.label, path: item.path }))
}

export function buildAppMenuForSession(
  role: string | undefined,
  gaCode: string | undefined,
  gaName: string | undefined,
  options: AppMenuBuildOptions = {},
): GaTenantDashboardMenuEntry[] {
  const {
    teamMenuManageVisible = false,
    dynamicNewsletterBoards = [],
    subscriptionExpired = false,
  } = options

  const base: GaTenantDashboardMenuEntry[] = (() => {
    if (role === 'SUPER_ADMIN') {
      return buildSuperAdminMenuEntries()
    }
    if (role === 'INSURER_MANAGER') {
      return itemsToEntries(INSURER_MANAGER_MENU)
    }
    if (role === 'LOSS_ADJUSTER') {
      return itemsToEntries(LOSS_ADJUSTER_MENU)
    }
    if (role === 'GA_STAFF') {
      return [
        { type: 'section' as const, label: '업무편의' },
        ...itemsToEntries([educationScheduleMenuItem, staffInsurerContactsViewItem]),
        ...itemsToEntries(GA_STAFF_MENU.filter((item) => item.path !== educationScheduleMenuItem.path && item.path !== staffInsurerContactsViewItem.path)),
        { type: 'section' as const, label: '원수사 소식지' },
        ...itemsToEntries(GA_INSURER_NEWS_MENU),
      ]
    }
    if (role === 'GA_ADMIN') {
      // GA 관리자: buildGaAdminManagementMenuEntries 만 반환.
      // teamMenuManageVisible / dynamicNewsletterBoards 옵션은 의도적으로 무시한다
      // (CRM·작성자 업로드 메뉴가 관리자 셸에 섞이지 않도록).
      return buildGaAdminManagementMenuEntries()
    }
    if (role === 'USER') {
      return buildGaTenantDashboardMenu(gaCode, gaName, {
        includeUserContractSignatures: USER_MENU_FEATURE_FLAGS.topLevelElectronicSignature,
        includeCustomerManagementNewsletter: USER_MENU_FEATURE_FLAGS.customerManagementNewsletter,
        includeCustomerManagementClaim: USER_MENU_FEATURE_FLAGS.customerManagementClaim,
        includeTopLevelInsuranceClaim: USER_MENU_FEATURE_FLAGS.topLevelInsuranceClaim,
        includeSharedAccountManagement: false,
        dynamicNewsletterBoards,
        menuRole: role,
      })
    }
    return []
  })()

  // 팀 관리 주입: `/team/files` 바로 다음 자리에 고정.
  // GA_ADMIN 관리 셸·비 USER 역할에는 주입하지 않는다 (클릭 후 권한 없음 방지).
  const withTeam: GaTenantDashboardMenuEntry[] = (() => {
    if (!teamMenuManageVisible || role !== 'USER') {
      return base
    }
    const filesIdx = base.findIndex(
      (entry) => entry.type === 'link' && entry.path === '/team/files',
    )
    const teamManageEntry: GaTenantDashboardMenuEntry = {
      type: 'link',
      label: '팀 관리',
      path: '/team/manage',
    }
    if (filesIdx >= 0) {
      return [...base.slice(0, filesIdx + 1), teamManageEntry, ...base.slice(filesIdx + 1)]
    }
    return [...base, teamManageEntry]
  })()

  const filtered = subscriptionExpired ? filterMenuForExpired(withTeam) : withTeam
  const userDashboardEntry: GaTenantDashboardMenuEntry = {
    type: 'link',
    label: '대시보드',
    path: '/dashboard',
    directTopLevel: true,
  }
  const userDashboardPrefix = role === 'USER' ? [userDashboardEntry] : []
  // DEV AI 비서: USER 기존 업무, GA_ADMIN·GA_STAFF 원수사 소식지 일괄 등록.
  const withAiAssistant =
    (role === 'USER' || role === 'GA_ADMIN' || role === 'GA_STAFF') && isAiFeatureVisible()
      ? [
          ...userDashboardPrefix,
          { type: 'link' as const, label: AI_SECRETARY_MENU_ITEM.label, path: AI_SECRETARY_MENU_ITEM.path },
          { type: 'divider' as const },
          ...filtered,
        ]
      : [...userDashboardPrefix, ...filtered]
  return applyEntitlementBadgesForSession(withAiAssistant, gaCode, gaName, options)
}

function filterMenuForExpired(
  entries: GaTenantDashboardMenuEntry[],
): GaTenantDashboardMenuEntry[] {
  const allowed = entries.filter((entry) => {
    if (entry.type === 'divider') {
      return true
    }
    if (entry.type !== 'link') {
      /* 'section' 카테고리 헤더는 EXPIRED 유저에게는 의미가 없으므로 제거한다. */
      return false
    }
    if (entry.disabled || entry.preparing) {
      return false
    }
    return isAllowedForExpiredFrontend(entry.path)
  })
  return collapseRedundantDividers(allowed)
}

function collapseRedundantDividers(
  entries: GaTenantDashboardMenuEntry[],
): GaTenantDashboardMenuEntry[] {
  const result: GaTenantDashboardMenuEntry[] = []
  for (const entry of entries) {
    if (entry.type !== 'divider') {
      result.push(entry)
      continue
    }
    const previous = result[result.length - 1]
    if (!previous || previous.type === 'divider') {
      continue
    }
    result.push(entry)
  }
  if (result[result.length - 1]?.type === 'divider') {
    result.pop()
  }
  return result
}

/**
 * 대시보드와 별개 — 자동차 신청 허브(GaCarInsuranceRoute) 판별용.
 * 코드 YJASSET 기준(영진에셋 테넌트).
 */
export const GA_CUSTOM_MENU: Record<string, GaTenantMenuItem[]> = {
  YJASSET: [{ label: '자동차 신청서', path: '/application' }],
}

export function normalizeGaMenuCode(raw: string | undefined): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
}

/** @deprecated buildGaTenantDashboardMenu 사용 */
export function buildGaTenantMenu(gaCode?: string | undefined, gaName?: string | undefined): GaTenantMenuItem[] {
  return buildGaTenantDashboardMenu(gaCode, gaName).flatMap((e) => {
    if (e.type !== 'link') {
      return []
    }
    return [{ label: e.label, path: e.disabled || e.preparing ? '#' : e.path }]
  })
}

/**
 * GA_CUSTOM_MENU에 자동차 신청 허브(`/application`)가 포함된 GA인지.
 */
export function isCarInsuranceFeatureEnabledForGa(gaCode: string | undefined): boolean {
  const code = normalizeGaMenuCode(gaCode)
  if (!code) {
    return false
  }
  const extra = GA_CUSTOM_MENU[code]
  if (!extra?.length) {
    return false
  }
  return extra.some((item) => {
    const base = item.path.split('?')[0]
    return base === '/application' || base.startsWith('/application/')
  })
}

/** 대시보드·워크스페이스와 동일: 영진에셋(이름) 또는 GA_CUSTOM_MENU 기준 자동차 허브 노출 */
export function isGaCarInsuranceHubEnabled(gaCode: string | undefined, gaName: string | undefined): boolean {
  const carByName = String(gaName ?? '').trim() === '영진에셋'
  return carByName || isCarInsuranceFeatureEnabledForGa(gaCode)
}
