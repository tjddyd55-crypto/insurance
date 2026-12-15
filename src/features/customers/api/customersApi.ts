import type { InsuranceApplicationRecord } from '../../application/domain/types'
import { ApiError, apiRequest } from '../../../lib/apiClient'
import type { CustomerBusinessInfo } from '../domain/customerBusinessInfo'
import type { CustomerContractStatus, CustomerNote, CustomerNotesBag, CustomerRecord } from '../domain/types'
import {
  normalizeCustomerBusinessInfo,
  normalizeCustomerFireInsuranceLocations,
} from '../domain/types'
import { normalizeCustomerCrmExtension, type CustomerCrmExtension } from '../domain/crmExtension'
import type { CustomerCarFormItem } from '../types/customerCarForm'
import {
  dedupeCustomersById,
  dedupeCustomersForSearch,
  logCustomerSearchDedupeDebug,
} from '../utils/customerSearchDedupe'

export type ListCustomersResult = {
  customers: CustomerRecord[]
  /** 삭제 제외, 동일 user·GA 스코프의 DB 전체 건수 */
  total: number
  nextOffset?: number
}

export type AssertCustomerDataOptions = {
  /** 목록 파싱 시 에러·로그에 인덱스 포함 */
  listIndex?: number
  /** PUT/POST 등 API 문맥 */
  context?: string
}

/**
 * 단일 고객 객체 무결성. null·비객체·id 누락 시 즉시 예외 (목록/상세 공통).
 * 잘못된 행을 건너뛰지 않아 데이터 문제를 바로 드러낸다.
 */
export function assertCustomerDataRecord(
  c: unknown,
  options?: AssertCustomerDataOptions,
): CustomerRecord {
  const listIndex = options?.listIndex
  const context = options?.context
  const label =
    listIndex != null && listIndex >= 0 ? `목록 인덱스 ${listIndex}` : '고객 데이터'

  if (!c || typeof c !== 'object') {
    console.error('[customersApi] ❌ invalid customer object:', label)
    throw new ApiError(
      listIndex != null && listIndex >= 0
        ? `고객 목록 ${listIndex}번째 항목이 유효하지 않습니다.`
        : `유효하지 않은 고객 데이터입니다${context ? ` (${context})` : ''}.`,
      500,
    )
  }
  const idRaw = (c as { id?: unknown }).id
  const id =
    typeof idRaw === 'number' && Number.isFinite(idRaw)
      ? idRaw
      : Number(idRaw)
  if (!Number.isInteger(id) || id < 1) {
    console.error('[customersApi] ❌ customer missing id:', label)
    throw new ApiError(
      listIndex != null && listIndex >= 0
        ? `고객 목록 ${listIndex}번째 항목에 id가 없습니다.`
        : `고객 id가 응답에 없습니다${context ? ` (${context})` : ''}.`,
      500,
    )
  }
  const row = c as Record<string, unknown>
  const withFlag = { ...(c as CustomerRecord & { isFavorite?: unknown }), id }
  const phoneFromPrimary = typeof withFlag.phone === 'string' ? withFlag.phone.trim() : ''
  const phoneFromSnake = typeof row.phone_number === 'string' ? row.phone_number.trim() : ''
  const phoneFromCamel = typeof row.phoneNumber === 'string' ? row.phoneNumber.trim() : ''
  const phone = phoneFromPrimary || phoneFromSnake || phoneFromCamel

  const crmExtension = normalizeCustomerCrmExtension(row.crmExtension ?? row.crm_extension)
  const referrerRaw = row.referrerName ?? row.referrer_name
  const referrerName =
    typeof referrerRaw === 'string' && referrerRaw.trim() ? referrerRaw.trim() : null

  const businessInfo = normalizeCustomerBusinessInfo(row.businessInfo ?? row.business_info)
  const fireInsuranceLocations = normalizeCustomerFireInsuranceLocations(
    row.fireInsuranceLocations ?? row.fire_insurance_locations,
  )

  return {
    ...withFlag,
    phone,
    phoneNumber: phone,
    isFavorite: withFlag.isFavorite === true,
    smsOptOut: withFlag.smsOptOut === true || row.sms_opt_out === true,
    crmExtension,
    referrerName,
    businessInfo,
    ...(fireInsuranceLocations.length > 0 ? { fireInsuranceLocations } : {}),
  }
}

/**
 * 고객 생성·수정 API: 서버는 `{ success, data: CustomerRecord }`를 주고,
 * apiRequest → safeApiResponse 가 `data`만 펼친 경우도 있다. 둘 다 처리한다.
 * LENIENT_DB_RESPONSES 등으로 `success:false` / 빈 data 가 2xx로 오면 성공으로 취급하지 않는다.
 */
export function normalizeCustomerMutationResponse(raw: unknown): unknown {
  if (raw == null) {
    throw new ApiError('고객을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 500)
  }
  if (Array.isArray(raw)) {
    throw new ApiError('고객을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 500)
  }
  if (typeof raw !== 'object') {
    throw new ApiError('고객을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 500)
  }
  const o = raw as Record<string, unknown>
  if (o.success === false) {
    const msg =
      typeof o.message === 'string' && o.message.trim()
        ? o.message.trim()
        : '고객을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    throw new ApiError(msg, 500)
  }
  if ('success' in o && 'data' in o && o.data !== undefined) {
    return o.data
  }
  return raw
}

export type CustomerListContractFilter = CustomerContractStatus | 'ALL'

export type ListCustomersOptions = {
  contractStatus?: CustomerListContractFilter
  limit?: number
  offset?: number
  consultationFilter?: '' | 'none' | 'has' | 'no_since'
  consultationStatus?:
    | 'all'
    | 'none'
    | 'has'
    | 'no_since'
    | 'has_consultation'
    | 'no_consultation'
    | 'no_consultation_since'
  consultationCutoffDate?: string
  consultationReferenceDate?: string
  noConsultationSince?: string
  consultationKeyword?: string
  consultationFrom?: string
  consultationTo?: string
  inflowSource?: string
  sort?: string
  followUpFilter?: string
  nextContactFrom?: string
  nextContactTo?: string
  birthdayToday?: boolean
  appLinked?: boolean
}

/** GET /api/customers 쿼리 문자열 SSOT (테스트·호출부 공유). */
export function buildListCustomersSearchParams(opts: ListCustomersOptions = {}): URLSearchParams {
  const q = new URLSearchParams()
  appendListCustomersQuery(q, opts)
  return q
}

function appendListCustomersQuery(q: URLSearchParams, opts: ListCustomersOptions) {
  if (opts.offset != null) q.set('offset', String(opts.offset))
  if (opts.contractStatus) q.set('contractStatus', opts.contractStatus)
  if (opts.birthdayToday) q.set('birthdayToday', '1')
  if (opts.appLinked) q.set('appLinked', '1')
  if (opts.limit != null) {
    q.set('limit', String(opts.limit))
  }
  const status =
    opts.consultationStatus ??
    (opts.consultationFilter === 'none' || opts.consultationFilter === 'has' || opts.consultationFilter === 'no_since'
      ? opts.consultationFilter
      : undefined)
  const statusParamMap: Record<string, string> = {
    none: 'no_consultation',
    has: 'has_consultation',
    no_since: 'no_consultation_since',
  }
  if (status === 'none' || status === 'has' || status === 'no_since') {
    q.set('consultationStatus', statusParamMap[status] ?? status)
    q.set('consultationFilter', status)
  } else if (opts.consultationFilter === 'none' || opts.consultationFilter === 'no_since') {
    q.set('consultationFilter', opts.consultationFilter)
  }
  const cutoff = (opts.consultationReferenceDate ?? opts.noConsultationSince ?? opts.consultationCutoffDate)?.trim()
  if (cutoff) {
    q.set('consultationReferenceDate', cutoff)
    q.set('noConsultationSince', cutoff)
  }
  const keyword = opts.consultationKeyword?.trim()
  if (keyword) {
    q.set('consultationKeyword', keyword)
  }
  const from = opts.consultationFrom?.trim()
  if (from) {
    q.set('consultationFrom', from)
  }
  const to = opts.consultationTo?.trim()
  if (to) {
    q.set('consultationTo', to)
  }
  const inflow = opts.inflowSource?.trim()
  if (inflow) {
    q.set('inflowSource', inflow)
  }
  const sort = opts.sort?.trim()
  if (sort) {
    q.set('sort', sort)
  }
  const followUpFilter = opts.followUpFilter?.trim()
  if (followUpFilter) {
    q.set('followUpFilter', followUpFilter)
  }
  const nextContactFrom = opts.nextContactFrom?.trim()
  if (nextContactFrom) {
    q.set('nextContactFrom', nextContactFrom)
  }
  const nextContactTo = opts.nextContactTo?.trim()
  if (nextContactTo) {
    q.set('nextContactTo', nextContactTo)
  }
}

export async function listCustomers(
  token: string,
  limitOrOpts: number | ListCustomersOptions = 500,
): Promise<ListCustomersResult> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const opts: ListCustomersOptions =
    typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : limitOrOpts ?? {}
  const q = buildListCustomersSearchParams(opts)
  const query = q.toString() ? `?${q.toString()}` : ''
  const body = await apiRequest<{ data?: unknown; total?: unknown } | unknown[]>(`/api/customers${query}`, { token })

  let rawRows: unknown[]
  let totalFromBody: number | undefined
  let nextOffset: number | undefined

  if (Array.isArray(body)) {
    rawRows = body
  } else {
    if (!body || typeof body !== 'object') {
      throw new ApiError('customers 응답 구조 오류입니다.', 500)
    }
    const data = (body as { data?: unknown }).data
    if (!Array.isArray(data)) {
      throw new ApiError('customers 응답 구조 오류: data가 배열이 아닙니다.', 500)
    }
    rawRows = data
    const next = (body as { nextOffset?: unknown }).nextOffset
    nextOffset = typeof next === 'number' && Number.isSafeInteger(next) ? next : undefined
    const t = (body as { total?: unknown }).total
    totalFromBody = typeof t === 'number' && Number.isFinite(t) ? t : undefined
  }

  /** DEV: 한 건라도 깨지면 즉시 실패. PROD: 무효 행만 건너뛰고 목록은 유지. */
  const customers = import.meta.env.DEV
    ? rawRows.map((row, idx) => assertCustomerDataRecord(row, { listIndex: idx }))
    : rawRows
        .map((row) => {
          try {
            return assertCustomerDataRecord(row)
          } catch {
            console.error('[listCustomers] invalid row skipped')
            return null
          }
        })
        .filter((c): c is CustomerRecord => c != null)

  const deduped = dedupeCustomersById(customers)
  if (deduped.length !== customers.length) {
    logCustomerSearchDedupeDebug({
      beforeCount: customers.length,
      afterCount: deduped.length,
      idDeduped: true,
      identityDeduped: false,
    })
  }

  const total =
    totalFromBody != null && Number.isFinite(totalFromBody)
      ? totalFromBody
      : deduped.length

  return { customers: deduped, total, ...(nextOffset === undefined ? {} : { nextOffset }) }
}

export async function listCustomerForms(
  token: string,
  customerId: number,
): Promise<InsuranceApplicationRecord[]> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  return apiRequest<InsuranceApplicationRecord[]>(`/api/customers/${customerId}/forms`, { token })
}

export async function searchCustomers(
  token: string,
  q: string,
  options?: { scopeGaId?: number | null; limit?: number },
): Promise<CustomerRecord[]> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const query = new URLSearchParams()
  const trimmed = q.trim()
  if (trimmed) {
    query.set('q', trimmed)
  }
  const limit = options?.limit
  query.set('limit', String(limit != null && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20))
  const sga = options?.scopeGaId
  if (sga != null && Number.isFinite(Number(sga)) && Number(sga) > 0) {
    query.set('scope_ga_id', String(sga))
  }
  const suffix = `?${query.toString()}`
  const rows = await apiRequest<CustomerRecord[]>(`/api/customers/search${suffix}`, { token })
  if (!Array.isArray(rows)) {
    throw new ApiError('고객 검색 응답 형식이 올바르지 않습니다.', 500)
  }
  const parsed = import.meta.env.DEV
    ? rows.map((row, idx) => assertCustomerDataRecord(row, { listIndex: idx }))
    : rows
        .map((row) => {
          try {
            return assertCustomerDataRecord(row)
          } catch {
            console.error('[searchCustomers] invalid row skipped')
            return null
          }
        })
        .filter((c): c is CustomerRecord => c != null)

  const { customers, meta } = dedupeCustomersForSearch(parsed)
  logCustomerSearchDedupeDebug(meta)
  return customers
}

export async function getCustomerById(
  token: string,
  customerId: number,
): Promise<CustomerRecord | null> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  if (!Number.isInteger(customerId) || customerId < 1) {
    return null
  }
  try {
    const raw = await apiRequest<unknown>(`/api/customers/${customerId}`, { token })
    return assertCustomerDataRecord(raw, { context: '고객 상세 조회' })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null
    }
    throw error
  }
}

export interface SaveCustomerPayload {
  name: string
  ssn?: string
  gender?: 'male' | 'female' | '' | null
  isDriver?: boolean | null
  carType?: string
  /** 레거시: 배열만 보내면 서버가 { items, insuranceHistory: '' }로 저장 */
  notes?: CustomerNote[] | CustomerNotesBag
  phone?: string
  carrier?: string
  address?: string
  height?: string
  weight?: string
  job?: string
  driving?: string
  medical?: string
  /** 등록 시 차량(고객 테이블 car_* 컬럼) — 선택 입력 */
  carNumber?: string
  carModel?: string
  carYear?: string
  renewalDate?: string
  /** YYYY-MM-DD */
  birthDate?: string
  crmExtension?: CustomerCrmExtension
  /** 다건 자동차(서버가 무시할 수 있음 — 대표차량은 car_* 로 동기화) */
  cars?: CustomerCarFormItem[]
  isFavorite?: boolean
  smsOptOut?: boolean
  contractStatus?: CustomerContractStatus
  /** 유입 경로 — 미지정·빈 문자열은 null 저장 */
  inflowSource?: string | null
  referrerName?: string | null
  businessInfo?: CustomerBusinessInfo | null
}

export interface UpdateCustomerCarPayload {
  carNumber: string
  carModel: string
  carYear: string
  renewalDate: string
}

/** 프로필·차량 필드 중 전달한 키만 서버에서 갱신 */
export type UpdateCustomerPayload = Partial<SaveCustomerPayload> & Partial<UpdateCustomerCarPayload>

function drivingTextFromIsDriver(isDriver: boolean | null): string {
  if (isDriver === true) {
    return '운전함'
  }
  if (isDriver === false) {
    return '운전 안함'
  }
  return ''
}

function normalizeCustomerRenewalDateForPut(raw: string | undefined | null): string {
  const s = String(raw ?? '').trim()
  if (!s) {
    return ''
  }
  const head = s.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : ''
}

/**
 * 메모 등 부분 UI에서도 편집 저장과 동일한 필드 구성으로 PUT해
 * 게이트웨이·서버가 기대하는 본문 형태를 맞춘다.
 */
export function customerRecordToUpdatePayload(
  customer: CustomerRecord,
  notes: CustomerNotesBag,
): UpdateCustomerPayload {
  const extFields = customer.crmExtension?.fields
  const hasExtension = extFields != null && typeof extFields === 'object' && Object.keys(extFields).length > 0
  return {
    name: customer.name.trim(),
    ssn: customer.ssn,
    phone: customer.phone,
    carrier: String(customer.carrier ?? '').trim(),
    address: customer.address,
    height: customer.height,
    weight: customer.weight,
    job: customer.job,
    driving: drivingTextFromIsDriver(customer.isDriver),
    medical: customer.medical,
    gender: customer.gender,
    isDriver: customer.isDriver,
    carType: (customer.carType ?? '').trim(),
    notes,
    carNumber: customer.carNumber,
    carModel: customer.carModel,
    carYear: String(customer.carYear ?? '').replace(/\D/g, ''),
    renewalDate: normalizeCustomerRenewalDateForPut(customer.renewalDate),
    isFavorite: customer.isFavorite === true,
    smsOptOut: customer.smsOptOut === true,
    inflowSource: customer.inflowSource ?? null,
    referrerName: customer.referrerName ?? null,
    ...(hasExtension
      ? {
          crmExtension: {
            v: customer.crmExtension?.v ?? 1,
            fields: { ...(customer.crmExtension?.fields ?? {}) },
          } satisfies CustomerCrmExtension,
        }
      : {}),
  }
}

export async function updateCustomer(
  token: string,
  customerId: number,
  payload: UpdateCustomerPayload,
): Promise<CustomerRecord> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  if (!Number.isInteger(customerId) || customerId < 1) {
    throw new ApiError('updateCustomer: 유효한 고객 id가 없습니다.', 400)
  }
  const raw = await apiRequest<unknown>(`/api/customers/${customerId}`, {
    method: 'PUT',
    token,
    body: JSON.stringify(payload),
  })
  return assertCustomerDataRecord(normalizeCustomerMutationResponse(raw), { context: '고객 수정' })
}

export async function updateCustomerCar(
  token: string,
  customerId: number,
  payload: UpdateCustomerCarPayload,
): Promise<CustomerRecord> {
  return updateCustomer(token, customerId, {
    carNumber: payload.carNumber,
    carModel: payload.carModel,
    carYear: payload.carYear,
    renewalDate: payload.renewalDate,
  })
}

export async function deleteCustomer(token: string, customerId: number): Promise<void> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  await apiRequest<{ success: boolean }>(`/api/customers/${customerId}`, {
    method: 'DELETE',
    token,
  })
}

export async function saveCustomer(
  token: string,
  payload: SaveCustomerPayload,
): Promise<CustomerRecord> {
  if (!token?.trim()) {
    throw new ApiError('로그인이 필요합니다.', 401)
  }
  const raw = await apiRequest<unknown>('/api/customers', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  })
  const created = assertCustomerDataRecord(normalizeCustomerMutationResponse(raw), {
    context: '고객 등록',
  })
  if (!(Number.isInteger(created.id) && created.id > 0)) {
    throw new ApiError('고객을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 500)
  }
  return created
}

/** 로그인 없이 ref(담당자 user id) 계정으로 고객 저장 (외부 입력 전용) */
export async function saveCustomerExternal(
  refUserId: string,
  payload: SaveCustomerPayload,
): Promise<CustomerRecord> {
  // 반드시 POST /api/customer/external-create 로 전송 (resolveApiUrl이 절대/상대 베이스 모두 처리)
  const raw = await apiRequest<unknown>('/api/customer/external-create', {
    method: 'POST',
    body: JSON.stringify({ refUserId, ...payload }),
  })
  return assertCustomerDataRecord(normalizeCustomerMutationResponse(raw), { context: '외부 고객 등록' })
}
