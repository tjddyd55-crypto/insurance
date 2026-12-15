import {
  ANDROID_APP_DOWNLOAD_URL,
  DESKTOP_DOWNLOAD_URL,
  ONE_FC_APP_STORE_URL,
} from '../constants/appInstallLinks'
import { businessInfo, formatPhoneForTelLink } from '../../../config/businessInfo.config'
import type { IntroScreenImage } from '../components/introduction/landing/IntroScreenFigure'

export const INTRO_DOCUMENT_TITLE = 'ONE FC — 보험업무 통합 플랫폼'

export const INTRO_TEL_HREF = `tel:${formatPhoneForTelLink(businessInfo.customerServicePhone)}`
export const INTRO_PHONE_DISPLAY = businessInfo.customerServicePhone

export const INTRO_NAV_ITEMS = [
  { id: 'overview', label: 'ONE FC' },
  { id: 'solution', label: '주요 기능' },
  { id: 'pricing', label: '이용요금' },
  { id: 'download', label: '다운로드' },
  { id: 'contact', label: '문의' },
] as const

/**
 * 이전 랜딩 앵커·북마크 호환용 id 문자열 (DOM 에 없을 수 있음).
 * 서버 SSOT 테스트·외부 링크가 참조하는 id 를 config 에 유지한다.
 */
export const INTRO_LEGACY_SECTION_ANCHORS = [
  'problem',
  'integration',
  'fc',
  'branch',
  'insurer',
  'customer',
  'structure',
  'comparison',
  'start',
] as const

export const INTRO_SECTION_IDS = [
  'overview',
  'pc-dashboard',
  'mobile-app',
  'solution',
  'customers',
  'claims',
  'sms',
  'insurer-news',
  'work-convenience',
  'file-share',
  'fax',
  'sync',
  'pricing',
  'coupon',
  'download',
  'contact',
] as const

export type IntroSectionId = (typeof INTRO_SECTION_IDS)[number]

export const INTRO_SCREEN_SHOTS = {
  pcDashboard: {
    src: '/introduction/screens/pc-dashboard.png',
    alt: 'ONE FC PC 업무 대시보드 화면 예시',
    width: 1280,
    height: 800,
  },
  pcCustomers: {
    src: '/introduction/screens/pc-customers.png',
    alt: 'ONE FC PC 고객관리 화면 예시',
    width: 1280,
    height: 800,
  },
  pcClaims: {
    src: '/introduction/screens/pc-claims.png',
    alt: 'ONE FC PC 보험금 청구 화면 예시',
    width: 1280,
    height: 800,
  },
  pcSms: {
    src: '/introduction/screens/pc-sms.png',
    alt: 'ONE FC PC 문자 및 AI 문자 화면 예시',
    width: 1280,
    height: 800,
  },
  pcNews: {
    src: '/introduction/screens/pc-news.png',
    alt: 'ONE FC PC 원수사 소식지 화면 예시',
    width: 1280,
    height: 800,
  },
  mobileDashboard: {
    src: '/introduction/screens/mobile-dashboard.png',
    alt: 'ONE FC 모바일 화면 — 대시보드 예시',
    width: 390,
    height: 844,
  },
  mobileCustomers: {
    src: '/introduction/screens/mobile-customers.png',
    alt: 'ONE FC 모바일 화면 — 고객관리 예시',
    width: 390,
    height: 844,
  },
} as const satisfies Record<string, IntroScreenImage>

export type IntroFeatureAvailability = 'available' | 'coming'

export const INTRO_HERO = {
  eyebrow: '보험업무 통합 플랫폼',
  title: '보험업무에 필요한\n모든 기능을 하나로',
  body: '고객관리부터 문자, 청구, 원수사 소식과 업무편의까지. 여러 프로그램을 오가던 복잡한 업무를 ONE FC 하나로 통합하세요.',
  primaryCta: 'ONE FC 설치하기',
  secondaryCta: '주요 기능 살펴보기',
  helperStrong: '사용할 기기에 맞는 ONE FC를 설치하세요.',
  helperSub: '회원가입은 설치한 앱 또는 PC 프로그램에서 진행됩니다.',
  diagramSources: ['고객관리', '문자', '청구', '원수사 소식', '업무편의', '동기화'] as const,
} as const

export const INTRO_PC_DASHBOARD = {
  eyebrow: 'PC DASHBOARD',
  title: '실제 PC 업무 대시보드',
  body: '사무실 PC에서 고객·업무·알림을 한 화면에서 확인하는 ONE FC 대시보드입니다.',
} as const

export const INTRO_MOBILE_APP = {
  eyebrow: 'MOBILE',
  title: '모바일 화면',
  body: '스마트폰 앱에서 고객 정보와 요청을 확인할 수 있습니다. 아래는 ONE FC 모바일 화면 예시입니다.',
  screenLabel: '모바일 화면',
} as const

export const INTRO_SOLUTION_BRIDGE = {
  eyebrow: 'SOLUTION',
  title: '주요 기능',
  body: 'ONE FC가 보험 FC 업무의 핵심 흐름을 어떻게 돕는지 기능별로 살펴보세요.',
} as const

export type IntroFeatureSectionContent = {
  id: IntroSectionId
  availability: IntroFeatureAvailability
  eyebrow: string
  title: string
  body: string
  bullets: readonly string[]
  imageKey?: keyof typeof INTRO_SCREEN_SHOTS
  comingBadge: string
  comingBody: string
  extraNote?: string
}

export const INTRO_GOOGLE_INTEGRATION_NOTE =
  '사용자가 선택한 Google Calendar 및 Google Tasks의 일정과 할 일을 ONE FC 일정 관리 화면에서 함께 확인하고, 허용한 경우 ONE FC에서 직접 추가·수정할 수 있도록 연동합니다.'

/** @deprecated googleOAuthPublicPages 테스트 호환 — 신규 코드는 INTRO_GOOGLE_INTEGRATION_NOTE 사용 */
export const INTRO_SOLUTION = {
  note: INTRO_GOOGLE_INTEGRATION_NOTE,
} as const

export const INTRO_FEATURE_SECTIONS: readonly IntroFeatureSectionContent[] = [
  {
    id: 'customers',
    availability: 'available',
    eyebrow: 'CUSTOMERS',
    title: '고객관리',
    body: '고객을 선택하면 기본 정보, 상담, 계약, 파일을 한곳에서 이어서 확인할 수 있습니다.',
    bullets: ['고객 검색·목록', '상담·메모', '계약·파일', '지도·지역 관리'],
    imageKey: 'pcCustomers',
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
  },
  {
    id: 'claims',
    availability: 'available',
    eyebrow: 'CLAIMS',
    title: '보험금 청구',
    body: '청구 요청과 첨부 자료, 진행 상태를 고객 단위로 정리해 확인합니다.',
    bullets: ['청구 요청 접수', '첨부파일', '진행 확인', '고객앱 연동'],
    imageKey: 'pcClaims',
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
  },
  {
    id: 'sms',
    availability: 'available',
    eyebrow: 'SMS & AI',
    title: '문자 및 AI 문자',
    body: '개인·단체 문자와 업무에 맞춘 자동 발송, AI 문자 작성 보조를 PC 업무 화면에서 이용할 수 있습니다.',
    bullets: ['개인·단체 문자', '자동 문자', 'AI 문자 초안', '발송 이력'],
    imageKey: 'pcSms',
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
  },
  {
    id: 'insurer-news',
    availability: 'available',
    eyebrow: 'INSURER NEWS',
    title: '원수사 소식지',
    body: '원수사별 시책·상품·공지를 소식지 형태로 모아 소속 FC가 확인합니다.',
    bullets: ['시책·상품 안내', '업무 공지', '교육 자료', '담당자 안내'],
    imageKey: 'pcNews',
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
  },
  {
    id: 'work-convenience',
    availability: 'available',
    eyebrow: 'PRODUCTIVITY',
    title: '업무편의 기능',
    body: '반복 업무를 줄이는 보험사 계정 관리, 신청서 PDF, 일정 연동 등 업무 편의 도구를 제공합니다.',
    bullets: ['보험사 계정', '신청서 PDF', '카드 수납', '일정·할 일 연동'],
    imageKey: 'pcDashboard',
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
    extraNote: INTRO_GOOGLE_INTEGRATION_NOTE,
  },
  {
    id: 'file-share',
    availability: 'coming',
    eyebrow: 'SHARE',
    title: '자료 공유 기능',
    body: '팀·지점 단위 자료 공유를 ONE FC 안에서 정리해 제공할 예정입니다.',
    bullets: ['공유 폴더', '권한 관리', '버전 보관'],
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
  },
  {
    id: 'fax',
    availability: 'coming',
    eyebrow: 'FAX',
    title: '팩스 기능',
    body: '업무 문서 전달을 위한 팩스 연동 기능을 준비 중입니다.',
    bullets: ['수신함 정리', '발송 이력', '고객 파일 연결'],
    comingBadge: '준비 중',
    comingBody: '순차 제공 예정',
  },
] as const

export const INTRO_SYNC = {
  eyebrow: 'SYNC',
  title: 'PC·모바일 데이터 동기화',
  body: '같은 ONE FC 계정으로 PC와 모바일에서 데이터를 맞춰 볼 수 있습니다.',
  devices: [
    { title: 'PC 프로그램 · 웹', desc: '고객관리 · 문자 · 자료 정리' },
    { title: '모바일 앱', desc: '고객 정보 · 요청 확인' },
  ] as const,
} as const

export const INTRO_PRICING = {
  eyebrow: 'PRICING',
  title: '부담 없이 시작하는 ONE FC',
  body: '한 달 무료로 체험하고, 이용 기간을 선택하세요.',
  monthlyCardLabel: '월간 이용권',
  annualCardLabel: '연간 이용권',
  vatNote: '부가세 포함',
  fallbackMessage: '요금 정보는 문의해 주세요',
  fallbackCta: '문의하기',
  loadingAria: '이용요금 정보를 불러오는 중',
} as const

export const INTRO_COUPON = {
  eyebrow: 'COUPON',
  title: '신규 가입 쿠폰',
  copyButton: '코드 복사',
  copiedFeedback: '복사됨',
  registerHint: 'ONE FC 설치 후 회원가입하고 쿠폰을 등록하세요.',
} as const

export const INTRO_DOWNLOAD = {
  eyebrow: 'DOWNLOAD',
  title: 'ONE FC를 설치하고 시작하세요',
  body: '사용할 기기에 맞는 ONE FC를 설치한 뒤 프로그램에서 회원가입하면 이용할 수 있습니다.',
  stepsTitle: 'ONE FC 이용 방법',
  steps: [
    {
      num: '1',
      title: '사용할 기기 선택',
      desc: 'Android · iPhone · PC 중 업무에 사용할 환경을 고릅니다.',
    },
    {
      num: '2',
      title: '앱 또는 PC 프로그램 설치',
      desc: '아래 다운로드 카드에서 스토어 또는 설치 파일로 이동합니다.',
    },
    {
      num: '3',
      title: '프로그램에서 회원가입 후 이용',
      desc: '설치한 ONE FC를 실행해 회원가입하면 바로 사용할 수 있습니다.',
    },
  ] as const,
  accountNote: 'PC와 모바일은 같은 ONE FC 계정으로 이용할 수 있습니다.',
  cards: [
    {
      id: 'android',
      eyebrow: 'ANDROID',
      title: 'Android 다운로드',
      desc: '안드로이드 휴대폰에서 ONE FC를 설치하고 이용하세요.',
      button: 'Android 앱 설치',
      note: '앱 설치 후 회원가입',
      href: ANDROID_APP_DOWNLOAD_URL,
      external: true,
    },
    {
      id: 'iphone',
      eyebrow: 'IPHONE',
      title: 'iOS 다운로드',
      desc: '아이폰에서 ONE FC를 설치하고 이용하세요.',
      button: 'iPhone 앱 설치',
      note: '앱 설치 후 회원가입',
      href: ONE_FC_APP_STORE_URL,
      external: true,
    },
    {
      id: 'pc',
      eyebrow: 'PC',
      title: 'PC 다운로드',
      desc: '사무실 PC에서 ONE FC를 설치하고 업무를 시작하세요.',
      button: 'PC 프로그램 다운로드',
      note: '프로그램 설치 후 회원가입',
      href: DESKTOP_DOWNLOAD_URL,
      external: false,
      download: true,
    },
  ] as const,
} as const

export const INTRO_CONTACT = {
  eyebrow: 'CONTACT',
  title: '문의 및 이용 안내',
  body: 'GA·지점 도입, 기능, 비용 또는 설치 방법이 궁금하시면 문의를 남겨 주세요.',
  phoneTitle: '전화 문의',
  phoneHours: '평일 09:00~18:00 · 상담 가능 시간을 남겨 주시면 맞춰 연락드립니다.',
  topicsTitle: '이런 문의를 도와드려요',
  topics: [
    'GA·지점 단체 도입 상담',
    '이용요금 문의',
    '기능 문의',
    '설치 지원',
    '원수사 소식지 운영 문의',
  ] as const,
  selfServeTitle: '바로 이용하실 분은 문의 없이 ONE FC를 설치할 수 있습니다.',
  selfServeLink: '설치하기',
  formTitle: '온라인 문의',
} as const

export const INTRO_INQUIRY_TYPES = [
  { value: 'FC_PERSONAL', label: 'FC 개인 이용 문의' },
  { value: 'BRANCH_ADOPTION', label: 'GA·지점 도입 문의' },
  { value: 'INSURER_NEWS', label: '원수사 소식지 문의' },
  { value: 'CUSTOMER_APP', label: '고객앱 문의' },
  { value: 'PRICING', label: '이용요금 문의' },
  { value: 'FEATURE', label: '기능 문의' },
  { value: 'INSTALL', label: '설치 문의' },
  { value: 'OTHER', label: '기타 문의' },
] as const

export const INTRO_CONTACT_TIMES = [
  { value: 'MORNING', label: '오전' },
  { value: 'AFTERNOON', label: '오후' },
  { value: 'EVENING', label: '저녁' },
  { value: 'ANYTIME', label: '상관없음' },
] as const

export type IntroInquiryType = (typeof INTRO_INQUIRY_TYPES)[number]['value']
export type IntroContactTime = (typeof INTRO_CONTACT_TIMES)[number]['value']