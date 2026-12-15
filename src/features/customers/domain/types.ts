import type { CustomerCrmExtension } from './crmExtension'
import type { CustomerBusinessInfo } from './customerBusinessInfo'
import { normalizeCustomerBusinessInfo } from './customerBusinessInfo'
import { parseAutoDebitDayFromUnknown } from '../utils/customerAutoDebitDay'

export type CustomerFireInsuranceLocation = {
  id: number
  customerId?: number
  address: string
  memo: string
  sortOrder?: number
}

export interface CustomerNote {
  id: string
  content: string
  createdAt: string
}

/** DB notes jsonb: 메모 목록 + 보험가입내역(긴 텍스트) + 계좌번호(자유 텍스트) + 병력 분리 필드 */
export interface CustomerNotesBag {
  items: CustomerNote[]
  insuranceHistory: string
  /** 계좌번호 — 은행명/예금주 등 자유 텍스트 허용(포맷 강제 없음) */
  accountNumber: string
  /** 은행명(선택) — 계좌번호 문자열과 분리 저장, 기존 혼합 문자열은 변경하지 않음 */
  bankName: string
  /** 5년 이내 수술/치료 관련 병력 */
  treatmentHistoryNote: string
  /** 5년 이내 약복용 관련 병력 */
  medicationHistoryNote: string
  /** 매월 자동이체일(1~31) — 미설정이면 null */
  autoDebitDay: number | null
}

export function normalizeCustomerNotesBag(raw: unknown): CustomerNotesBag {
  if (Array.isArray(raw)) {
    return {
      items: raw as CustomerNote[],
      insuranceHistory: '',
      accountNumber: '',
      bankName: '',
      treatmentHistoryNote: '',
      medicationHistoryNote: '',
      autoDebitDay: null,
    }
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    const items = Array.isArray(o.items) ? (o.items as CustomerNote[]) : []
    const ih = o.insuranceHistory
    const acc = o.accountNumber
    const bank = o.bankName
    const treatment = o.treatmentHistoryNote
    const medication = o.medicationHistoryNote
    return {
      items,
      insuranceHistory: typeof ih === 'string' ? ih : '',
      accountNumber: typeof acc === 'string' ? acc : '',
      bankName: typeof bank === 'string' ? bank.trim().slice(0, 50) : '',
      treatmentHistoryNote: typeof treatment === 'string' ? treatment : '',
      medicationHistoryNote: typeof medication === 'string' ? medication : '',
      autoDebitDay: parseAutoDebitDayFromUnknown(o.autoDebitDay),
    }
  }
  return {
    items: [],
    insuranceHistory: '',
    accountNumber: '',
    bankName: '',
    treatmentHistoryNote: '',
    medicationHistoryNote: '',
    autoDebitDay: null,
  }
}

export function customerNoteItems(c: Pick<CustomerRecord, 'notes'>): CustomerNote[] {
  return normalizeCustomerNotesBag(c.notes).items
}

export function customerInsuranceHistoryText(c: Pick<CustomerRecord, 'notes'>): string {
  return normalizeCustomerNotesBag(c.notes).insuranceHistory.trim()
}

export function customerAccountNumberText(c: Pick<CustomerRecord, 'notes'>): string {
  return normalizeCustomerNotesBag(c.notes).accountNumber.trim()
}

export type CustomerContractStatus = 'CONTRACTED' | 'UNCONTRACTED'

export interface CustomerRecord {
  id: number
  userId: string
  name: string
  /** `customers.customer_code` — 동일 GA 내 고객번호 */
  customerCode?: string | null
  ssn: string
  /** null: 미선택·구데이터 */
  gender: 'male' | 'female' | null
  insuranceAge: number | null
  /** YYYY-MM-DD (customers.birth_date) */
  birthDate?: string | null
  /** YYYY-MM-DD */
  nextAgeDate: string | null
  isDriver: boolean | null
  /** 운전 시 차종 (자유 입력) */
  carType: string
  notes: CustomerNotesBag
  phone: string
  deviceContactLabels?: string[]
  /**
   * 목록/상세 파싱(`assertCustomerDataRecord`) 이후 `phone`과 동일한 정규화 값.
   * API가 `phone_number` / `phoneNumber`만 줄 때도 UI·로그에서 camelCase로 읽기 위함.
   */
  phoneNumber?: string
  /** 레거시: 신규 저장 시 사용 안 함 */
  carrier: string
  address: string
  addressSido?: string | null
  addressSigungu?: string | null
  addressEupmyeondong?: string | null
  height: string
  weight: string
  job: string
  driving: string
  medical: string
  carNumber: string
  carModel: string
  carYear: string
  /** YYYY-MM-DD 만기·갱신 예정일 */
  renewalDate: string
  /** YYYY-MM-DD 최신 상담일 (없으면 null) */
  lastConsultDate?: string | null
  /** API alias — lastConsultDate 와 동일 */
  lastConsultationAt?: string | null
  /** 최근 상담 내용 1줄 요약 */
  lastConsultationMemo?: string | null
  lastConsultationSummary?: string | null
  /** 상담 내역 건수 */
  consultationCount?: number
  /** 상담 내역 1건 이상 여부 */
  hasConsultation?: boolean
  /** 유입 경로 (미지정·null 허용) */
  inflowSource?: string | null
  /** 유입 경로 상세(소개자·이관한 사람) — referrer_name 재사용 */
  referrerName?: string | null
  /** 다음 연락 예정일 (활성 후속관리 기준) */
  nextContactDate?: string | null
  followUpStatus?: string | null
  contactResult?: string | null
  followUpNotePreview?: string | null
  overdueFollowUp?: boolean
  todayFollowUp?: boolean
  /** 중요 고객(즐겨찾기) — 목록 상단 정렬·필터에 사용 */
  isFavorite: boolean
  /** CRM 문자(단체/예약/자동) 수신거부 */
  smsOptOut: boolean
  contractStatus?: CustomerContractStatus
  /** 업종별 확장 필드 (government / gym 등) — canonical fieldKey SSOT */
  crmExtension?: CustomerCrmExtension
  /** 사업자 정보 — null이면 미입력 */
  businessInfo?: CustomerBusinessInfo | null
  /** 화재보험 소재지 — 상세 조회 시 포함, 목록에서는 생략 가능 */
  fireInsuranceLocations?: CustomerFireInsuranceLocation[]
  createdAt: string
}

export function normalizeCustomerFireInsuranceLocations(raw: unknown): CustomerFireInsuranceLocation[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: CustomerFireInsuranceLocation[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const o = item as Record<string, unknown>
    const id = Number(o.id)
    if (!Number.isFinite(id)) {
      continue
    }
    out.push({
      id,
      customerId: o.customerId != null ? Number(o.customerId) : undefined,
      address: String(o.address ?? '').trim(),
      memo: String(o.memo ?? '').trim(),
      sortOrder: o.sortOrder != null ? Number(o.sortOrder) : undefined,
    })
  }
  return out
}

export { normalizeCustomerBusinessInfo }
