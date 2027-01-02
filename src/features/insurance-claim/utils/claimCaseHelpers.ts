import type { ClaimDocumentFieldSpec } from '../api/claimRequestsApi'
import type { ClaimCaseCommonData, ClaimCasePerson } from '../api/claimCasesApi'
import { claimDataKeyFromFieldKey, filterTemplateFormFields } from './claimTemplateFormFields'

const LOCKED_REQUEST_STATUSES = new Set(['generated', 'downloaded', 'fax_ready', 'fax_sent'])

export function maskResidentNumber(ssn: string | null | undefined): string {
  const digits = String(ssn ?? '').replace(/\D/g, '')
  if (digits.length < 7) {
    return digits.length >= 6 ? `${digits.slice(0, 6)}-*******` : digits || '—'
  }
  return `${digits.slice(0, 6)}-*******`
}

export function maskPhoneForList(phone: string | null | undefined): string {
  const raw = String(phone ?? '').trim()
  if (!raw) return '—'
  const digits = raw.replace(/\D/g, '')
  if (digits.length >= 10) {
    return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`
  }
  return raw.replace(/\d(?=\d{2})/g, '*')
}

export function parseBirthYearFromSsn(ssn: string): number | null {
  const digits = String(ssn ?? '').replace(/\D/g, '')
  if (digits.length < 7) return null
  const yy = Number(digits.slice(0, 2))
  const centuryCode = Number(digits[6])
  if (!Number.isFinite(yy) || !Number.isFinite(centuryCode)) return null
  if ([1, 2, 5, 6].includes(centuryCode)) return 1900 + yy
  if ([3, 4, 7, 8].includes(centuryCode)) return 2000 + yy
  if ([9, 0].includes(centuryCode)) return 1800 + yy
  return 1900 + yy
}

export function computeAgeFromSsn(ssn: string, referenceDate: Date = new Date()): number | null {
  const digits = String(ssn ?? '').replace(/\D/g, '')
  if (digits.length < 7) return null
  const birthYear = parseBirthYearFromSsn(ssn)
  if (birthYear == null) return null
  const mm = Number(digits.slice(2, 4))
  const dd = Number(digits.slice(4, 6))
  if (!Number.isFinite(mm) || !Number.isFinite(dd) || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return null
  }
  let age = referenceDate.getFullYear() - birthYear
  const hadBirthday =
    referenceDate.getMonth() + 1 > mm ||
    (referenceDate.getMonth() + 1 === mm && referenceDate.getDate() >= dd)
  if (!hadBirthday) age -= 1
  return age
}

function digitsOnlySsn(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '')
}

function computeAgeFromIsoDate(iso: string, referenceDate: Date): number | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (!Number.isFinite(y) || m < 1 || m > 12 || d < 1 || d > 31) return null
  let age = referenceDate.getFullYear() - y
  const hadBirthday =
    referenceDate.getMonth() + 1 > m ||
    (referenceDate.getMonth() + 1 === m && referenceDate.getDate() >= d)
  if (!hadBirthday) age -= 1
  return age
}

function birthIsoFromPerson(person: { ssn?: string; birthDate?: string }): string | null {
  const birthDigits = String(person.birthDate ?? '').replace(/\D/g, '')
  if (birthDigits.length >= 8) {
    return `${birthDigits.slice(0, 4)}-${birthDigits.slice(4, 6)}-${birthDigits.slice(6, 8)}`
  }
  const ssnDigits = digitsOnlySsn(person.ssn)
  if (ssnDigits.length >= 7) {
    const yy = Number(ssnDigits.slice(0, 2))
    const mm = ssnDigits.slice(2, 4)
    const dd = ssnDigits.slice(4, 6)
    const centuryCode = Number(ssnDigits[6])
    let year: number | null = null
    if ([3, 4, 7, 8].includes(centuryCode)) year = 2000 + yy
    else if ([1, 2, 5, 6].includes(centuryCode)) year = 1900 + yy
    else if ([9, 0].includes(centuryCode)) year = 1800 + yy
    if (year != null && mm && dd) return `${year}-${mm}-${dd}`
  }
  const birthYear = parseBirthYearFromSsn(String(person.ssn ?? ''))
  if (birthYear != null && ssnDigits.length >= 6) {
    return `${birthYear}-${ssnDigits.slice(2, 4)}-${ssnDigits.slice(4, 6)}`
  }
  return null
}

/** 동일 인물 여부 — 이름·주민번호(있을 때) 비교 */
export function isSamePersonIdentity(
  a: { name?: string; ssn?: string } | null | undefined,
  b: { name?: string; ssn?: string } | null | undefined,
): boolean {
  if (!a || !b) return false
  const nameA = String(a.name ?? '').trim()
  const nameB = String(b.name ?? '').trim()
  if (!nameA || !nameB) return false
  const ssnA = digitsOnlySsn(a.ssn)
  const ssnB = digitsOnlySsn(b.ssn)
  if (ssnA && ssnB) return nameA === nameB && ssnA === ssnB
  return nameA === nameB
}

export function isMinorInsuredFromPerson(
  person: { ssn?: string; birthDate?: string },
  referenceDate: Date = new Date(),
): boolean {
  const iso = birthIsoFromPerson(person)
  if (iso) {
    const age = computeAgeFromIsoDate(iso, referenceDate)
    return age != null && age < 19
  }
  const age = computeAgeFromSsn(String(person.ssn ?? ''), referenceDate)
  if (age == null) return false
  return age < 19
}

export function isMinorInsuredFromSsn(ssn: string, referenceDate: Date = new Date()): boolean {
  return isMinorInsuredFromPerson({ ssn }, referenceDate)
}

export function isClaimRequestLocked(status: string): boolean {
  return LOCKED_REQUEST_STATUSES.has(String(status ?? '').trim())
}

export function faxStatusLabel(faxStatus: string | null | undefined): string {
  const key = String(faxStatus ?? 'not_ready').trim()
  if (key === 'pending') return '발송 대기 준비'
  if (key === 'sending') return '발송 중'
  if (key === 'sent') return '발송 완료'
  if (key === 'failed') return '발송 실패'
  return '팩스 미연동'
}

/** UI는 실제 fax_status가 sent일 때만 '발송 완료'를 노출한다. */
export function displayFaxStatusLabel(faxStatus: string | null | undefined): string {
  return faxStatusLabel(faxStatus)
}

function formatKstYmdCompact(createdAt: string | null | undefined): string {
  const raw = String(createdAt ?? '').trim()
  if (!raw) return '00000000'
  const parsed = new Date(raw)
  if (!Number.isNaN(parsed.getTime())) {
    const ymd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed)
    return ymd.replace(/-/g, '')
  }
  const datePart = raw.slice(0, 10).replace(/-/g, '')
  return /^\d{8}$/.test(datePart) ? datePart : '00000000'
}

export function formatClaimCaseNumber(caseId: number, createdAt: string | null | undefined): string {
  const ymd = formatKstYmdCompact(createdAt)
  return `FC-${ymd}-${caseId}`
}

export type ClaimGeneratedDocEntry = {
  kind: string
  pageCount?: number | null
  fileName?: string
  label?: string
}

export function pageCountForGeneratedKind(
  metadata: { documents?: ClaimGeneratedDocEntry[] } | null | undefined,
  kind: string,
): number | null {
  const doc = (metadata?.documents ?? []).find((d) => d.kind === kind)
  return doc?.pageCount != null ? Number(doc.pageCount) : null
}

export function attachmentPagesFromGenerated(
  metadata: { documents?: ClaimGeneratedDocEntry[] } | null | undefined,
): number {
  const full = pageCountForGeneratedKind(metadata, 'full')
  const bundle = pageCountForGeneratedKind(metadata, 'bundle')
  if (full == null || bundle == null) return 0
  return Math.max(0, full - bundle)
}

export const CLAIM_CASE_ENTRY_TYPE_LABELS: Record<string, string> = {
  new: '신규',
  reclaim: '재청구',
  customer_app: '고객앱 접수',
}

export function caseStatusLabel(status: string): string {
  const key = String(status ?? '').trim()
  const map: Record<string, string> = {
    draft: '작성 중',
    signature_pending: '서명 대기',
    ready: '작성 완료',
    generated: 'PDF 생성됨',
    downloaded: '다운로드됨',
    fax_ready: '팩스 준비',
    fax_sent: '팩스 발송',
    failed: '실패',
    cancelled: '취소',
  }
  return map[key] ?? key
}

export function claimTypeLabel(raw: string | undefined): string {
  const key = String(raw ?? '').trim()
  const map: Record<string, string> = {
    disease: '질병',
    injury: '상해',
    traffic: '교통사고',
  }
  return map[key] ?? (key || '—')
}

export function templateFieldUnionKey(field: ClaimDocumentFieldSpec): string {
  const mapping = field.dataMapping
  if (mapping?.customerFieldKey) return `cust:${mapping.customerFieldKey}`
  const claimKey = claimDataKeyFromFieldKey(String(field.fieldKey ?? ''))
  return `field:${claimKey || String(field.fieldKey ?? '')}`
}

export function unionTemplateFieldsAcrossCompanies(
  fieldsPerCompany: ClaimDocumentFieldSpec[][],
): ClaimDocumentFieldSpec[] {
  const byKey = new Map<string, ClaimDocumentFieldSpec>()
  for (const fields of fieldsPerCompany) {
    for (const field of filterTemplateFormFields(fields)) {
      const key = templateFieldUnionKey(field)
      const existing = byKey.get(key)
      if (!existing) {
        byKey.set(key, field)
        continue
      }
      const req = Boolean(field.required) || Boolean(existing.required)
      byKey.set(key, { ...existing, required: req })
    }
  }
  return [...byKey.values()]
}

export function estimateMaxCharsForTemplateField(field: ClaimDocumentFieldSpec): number | null {
  const placements = field.placements ?? []
  if (placements.length === 0) return null
  let maxSingle = 0
  for (const placement of placements) {
    const width = Number(placement.width ?? 0)
    const height = Number(placement.height ?? 0)
    const fontSize = 10
    const charWidth = fontSize * 0.95
    if (!(width > 0 && charWidth > 0)) continue
    const perLine = Math.max(1, Math.floor(width / charWidth))
    const lines =
      height > 0 && fontSize > 0 ? Math.max(1, Math.floor(height / (fontSize * 1.2))) : 1
    maxSingle = Math.max(maxSingle, perLine * lines)
  }
  return maxSingle > 0 ? maxSingle : null
}

export function longTextOverflowWarning(
  value: string,
  maxChars: number | null,
): string | null {
  if (maxChars == null || maxChars <= 0) return null
  if (value.length <= maxChars) return null
  return `선택한 보험회사 양식 칸에 들어가지 않을 수 있어요 (최대 약 ${maxChars}자)`
}

export type PaymentHolderMode = 'insured' | 'contractor' | 'beneficiary' | 'custom'

export function resolvePaymentHolderFromCommonData(
  common: ClaimCaseCommonData,
): { name: string; ssn: string; relation: string } {
  const payment = common.paymentData ?? {}
  const holderMode = String(payment.holderMode ?? 'insured').trim() as PaymentHolderMode
  const contractor =
    common.contractorMode === 'same' ? common.insured : common.contractor
  let beneficiary = common.insured
  if (common.beneficiaryMode === 'contractor') beneficiary = contractor
  else if (common.beneficiaryMode === 'custom') beneficiary = common.beneficiary

  if (holderMode === 'contractor') {
    return {
      name: contractor.name ?? '',
      ssn: payment.holderSsn || contractor.ssn || '',
      relation: payment.holderRelation || contractor.relationToInsured || '',
    }
  }
  if (holderMode === 'beneficiary') {
    return {
      name: beneficiary.name ?? '',
      ssn: payment.holderSsn || beneficiary.ssn || '',
      relation: payment.holderRelation || beneficiary.relationToInsured || '',
    }
  }
  if (holderMode === 'custom') {
    return {
      name: payment.accountHolder ?? '',
      ssn: payment.holderSsn ?? '',
      relation: payment.holderRelation ?? '',
    }
  }
  return {
    name: common.insured.name ?? '',
    ssn: payment.holderSsn || common.insured.ssn || '',
    relation: payment.holderRelation || '',
  }
}

export function validateClaimInfoStepMinimal(common: ClaimCaseCommonData): string | null {
  if (!String(common.insured?.name ?? '').trim()) {
    return '피보험자 이름을 입력해 주세요.'
  }
  const claimData = common.claimData ?? {}
  const claimType = String(claimData.claimType ?? claimData.claim_type ?? '').trim()
  if (!claimType) {
    return '사고 유형(질병/상해/교통사고)을 선택해 주세요.'
  }
  if (claimType === 'disease') {
    return null
  }
  const accidentDatetime = String(
    claimData.accidentDatetime ??
      claimData.accident_datetime ??
      claimData.claim_accident_datetime ??
      '',
  ).trim()
  const accidentDate = String(claimData.accidentDate ?? claimData.accident_date ?? '').trim()
  const treatmentDate = String(claimData.treatmentDate ?? claimData.treatment_date ?? '').trim()
  if (!accidentDatetime && !accidentDate && !treatmentDate) {
    return '사고일시를 입력해 주세요.'
  }
  return null
}

const CLAIM_TYPE_CHECKBOX_FIELD_KEYS = new Set([
  'claim_type_disease',
  'claim_type_injury',
  'claim_type_traffic',
  'claim_type_other',
  'claim_claim_type',
])

const INTERNAL_CLAIM_MAPPING_FIELD_KEYS = new Set([
  'claim_intake_new',
  'claim_type_other',
  'claim_claim_type',
])

/** PDF 매핑용 내부 키 — 고객 UI에 노출하지 않는다 */
export function isInternalClaimMappingFieldKey(fieldKey: string): boolean {
  const key = String(fieldKey ?? '').trim()
  if (!key) return true
  if (INTERNAL_CLAIM_MAPPING_FIELD_KEYS.has(key)) return true
  if (CLAIM_TYPE_CHECKBOX_FIELD_KEYS.has(key)) return true
  if (key.startsWith('claim_intake_')) return true
  if (key.startsWith('claim_type_')) return true
  if (key.endsWith('_check')) return true
  if (/^consent_/.test(key)) return true
  if (
    key.startsWith('claim_notify_') &&
    key !== 'claim_notify_name' &&
    key !== 'claim_notify_extra_phone' &&
    key !== 'notify_name' &&
    key !== 'notify_phone'
  ) {
    return true
  }
  return false
}

const ACCIDENT_FIELDS_HIDDEN_FOR_DISEASE = new Set([
  'claim_accident_datetime',
  'claim_accident_date',
  'claim_accident_place',
  'accident_datetime',
  'accident_date',
  'accident_place',
])

export function isTemplateFieldHiddenForClaimType(
  fieldKey: string,
  claimType: string | undefined,
): boolean {
  const key = String(fieldKey ?? '').trim()
  if (!key) return true
  if (CLAIM_TYPE_CHECKBOX_FIELD_KEYS.has(key) || /^claim_type_/.test(key)) {
    return true
  }
  const type = String(claimType ?? '').trim()
  if (type !== 'injury' && type !== 'traffic' && ACCIDENT_FIELDS_HIDDEN_FOR_DISEASE.has(key)) {
    return true
  }
  return false
}

/** 빈 법정대리인 입력 템플릿 (미성년 피보험자를 자동 복사하지 않음) */
export function defaultGuardianFromCommon(_common: ClaimCaseCommonData): ClaimCasePerson {
  return { name: '', ssn: '', phone: '', relationToInsured: '' }
}

/** 저장본에 guardianMode가 없을 때, 구분된 법정대리인 입력은 custom으로 간주한다. */
export function resolveEffectiveGuardianMode(
  common: Pick<
    ClaimCaseCommonData,
    'guardianMode' | 'guardian' | 'insured' | 'contractor' | 'contractorMode'
  >,
): 'contractor' | 'custom' {
  const raw = String(common.guardianMode ?? '').trim()
  if (raw === 'custom' || raw === 'contractor') return raw
  if (!isMinorInsuredFromPerson(common.insured ?? {})) return 'contractor'
  const guardianName = String(common.guardian?.name ?? '').trim()
  if (!guardianName) return 'contractor'
  if (isSamePersonIdentity(common.guardian, common.insured)) return 'contractor'
  const contractorPerson =
    common.contractorMode === 'same' ? common.insured : common.contractor
  if (isSamePersonIdentity(common.guardian, contractorPerson)) return 'contractor'
  return 'custom'
}

export type SelectedCompanyFieldSummary = {
  companyId: number
  companyName: string
  fieldKeys: string[]
}

export type ClaimIdentityTypeKey =
  | 'resident_id'
  | 'driver_license'
  | 'alien_card'
  | 'domestic_residence'

/** 신분증 종류를 「선택 안 함」으로 되돌릴 때 claimData 에서 함께 비울 필드(camel·snake 별칭). */
export function claimIdentityDetailsClearPatch(): Record<string, string> {
  return {
    identityType: '',
    identity_type: '',
    identityIssueDate: '',
    identity_issue_date: '',
    identityIssuer: '',
    identity_issuer: '',
    driverLicenseNumber: '',
    driver_license_number: '',
    driverLicenseSerial: '',
    driver_license_serial: '',
    alienCardNumber: '',
    alien_card_number: '',
    alienCardSerial: '',
    alien_card_serial: '',
    domesticResidenceNumber: '',
    domestic_residence_number: '',
    residentIdNumber: '',
    resident_id_number: '',
    resident_id_issue_date: '',
    driver_license_issue_date: '',
    alien_card_issue_date: '',
  }
}

export type ClaimNotifyChannelKey = 'sms' | 'phone' | 'mail' | 'email' | 'fax'

const IDENTITY_SECTION_FIELD_KEYS = [
  'claim_identity_resident_id',
  'claim_identity_driver_license',
  'claim_identity_alien_card',
  'claim_identity_domestic_residence',
  'claim_resident_id_issue_date',
  'claim_driver_license_number',
  'claim_driver_license_serial',
  'claim_driver_license_issue_date',
  'claim_identity_issuer',
  'claim_identity_issue_date',
  'claim_alien_card_number',
  'claim_alien_card_serial',
  'claim_alien_card_issue_date',
  'claim_resident_id_number',
  'claim_domestic_residence_number',
] as const

const IDENTITY_TYPE_ORDER: ClaimIdentityTypeKey[] = [
  'resident_id',
  'driver_license',
  'alien_card',
  'domestic_residence',
]

const RESIDENT_ID_TYPE_KEYS = [
  'claim_identity_resident_id',
  'claim_resident_id_issue_date',
  'claim_resident_id_number',
] as const

const DRIVER_LICENSE_TYPE_KEYS = [
  'claim_identity_driver_license',
  'claim_driver_license_number',
  'claim_driver_license_serial',
  'claim_driver_license_issue_date',
] as const

const ALIEN_CARD_TYPE_KEYS = [
  'claim_identity_alien_card',
  'claim_alien_card_number',
  'claim_alien_card_serial',
  'claim_alien_card_issue_date',
] as const

const DOMESTIC_RESIDENCE_TYPE_KEYS = [
  'claim_identity_domestic_residence',
  'claim_domestic_residence_number',
] as const

const NOTIFY_CHANNEL_ORDER: ClaimNotifyChannelKey[] = ['sms', 'phone', 'mail', 'email', 'fax']

const NOTIFY_SECTION_FIELD_KEYS = [
  'claim_notify_channel_sms',
  'claim_notify_progress_sms',
  'claim_notify_channel_phone',
  'claim_notify_progress_phone',
  'claim_notify_channel_mail',
  'claim_notify_progress_mail',
  'claim_notify_channel_email',
  'claim_notify_progress_email',
  'claim_notify_channel_fax',
  'claim_notify_channel',
  'claim_notify_extra',
  'claim_notify_mail_address',
  'claim_notify_fax',
  'claim_notify_extra_fax',
] as const

function summaryHasAnyKey(summary: SelectedCompanyFieldSummary, keys: readonly string[]): boolean {
  return keys.some((key) => summary.fieldKeys.includes(key))
}

function supportedIdentityTypesForCompany(fieldKeys: string[]): ClaimIdentityTypeKey[] {
  const types: ClaimIdentityTypeKey[] = []
  if (RESIDENT_ID_TYPE_KEYS.some((k) => fieldKeys.includes(k))) types.push('resident_id')
  if (DRIVER_LICENSE_TYPE_KEYS.some((k) => fieldKeys.includes(k))) types.push('driver_license')
  if (ALIEN_CARD_TYPE_KEYS.some((k) => fieldKeys.includes(k))) types.push('alien_card')
  if (DOMESTIC_RESIDENCE_TYPE_KEYS.some((k) => fieldKeys.includes(k))) types.push('domestic_residence')
  return types
}

function notifyChannelsForCompany(fieldKeys: string[]): ClaimNotifyChannelKey[] {
  const has = (key: string) => fieldKeys.includes(key)
  const channels: ClaimNotifyChannelKey[] = []
  if (has('claim_notify_channel_sms') || has('claim_notify_progress_sms') || has('claim_notify_channel')) {
    channels.push('sms')
  }
  if (
    has('claim_notify_channel_phone') ||
    has('claim_notify_progress_phone') ||
    has('claim_notify_channel') ||
    has('claim_notify_extra')
  ) {
    channels.push('phone')
  }
  if (has('claim_notify_channel_mail') || has('claim_notify_progress_mail') || has('claim_notify_channel')) {
    channels.push('mail')
  }
  if (
    has('claim_notify_channel_email') ||
    has('claim_notify_progress_email') ||
    has('claim_notify_channel') ||
    has('claim_notify_extra')
  ) {
    channels.push('email')
  }
  if (has('claim_notify_channel_fax') || has('claim_notify_extra')) {
    channels.push('fax')
  }
  return channels
}

export function getIdentitySectionSpec(summaries: SelectedCompanyFieldSummary[]) {
  const matchingCompanies = summaries.filter((summary) =>
    summaryHasAnyKey(summary, IDENTITY_SECTION_FIELD_KEYS),
  )
  const allKeys = matchingCompanies.flatMap((c) => c.fieldKeys)
  const hasKey = (keys: string[]) => keys.some((k) => allKeys.includes(k))

  const supportedTypes: ClaimIdentityTypeKey[] = []
  for (const typeKey of IDENTITY_TYPE_ORDER) {
    if (matchingCompanies.some((c) => supportedIdentityTypesForCompany(c.fieldKeys).includes(typeKey))) {
      supportedTypes.push(typeKey)
    }
  }

  return {
    visible: matchingCompanies.length > 0,
    companyNames: matchingCompanies.map((c) => c.companyName),
    supportedTypes,
    needsIssuer: hasKey(['claim_identity_issuer']),
    needsResidentIssueDate: hasKey(['claim_resident_id_issue_date', 'claim_identity_issue_date']),
    needsDriverIssueDate: hasKey(['claim_driver_license_issue_date', 'claim_identity_issue_date']),
    needsDriverSerial: hasKey(['claim_driver_license_serial']),
    needsAlienNumber: hasKey(['claim_alien_card_number']),
    needsAlienSerial: hasKey(['claim_alien_card_serial']),
    needsAlienIssueDate: hasKey(['claim_alien_card_issue_date', 'claim_identity_issue_date']),
    needsDomesticNumber: hasKey(['claim_domestic_residence_number']),
    needsDomesticIssueDate: hasKey(['claim_identity_issue_date']),
  }
}

export function getGuardian2SectionSpec(summaries: SelectedCompanyFieldSummary[]) {
  const matchingCompanies = summaries.filter((summary) =>
    summary.fieldKeys.some((key) => /guardian_2|guardian2/i.test(key)),
  )
  return {
    visible: matchingCompanies.length > 0,
    companyNames: matchingCompanies.map((c) => c.companyName),
  }
}

export function getNotifyChannelSectionSpec(summaries: SelectedCompanyFieldSummary[]) {
  const matchingCompanies = summaries.filter((summary) =>
    summaryHasAnyKey(summary, NOTIFY_SECTION_FIELD_KEYS),
  )
  const channels: ClaimNotifyChannelKey[] = []
  for (const channel of NOTIFY_CHANNEL_ORDER) {
    if (matchingCompanies.some((c) => notifyChannelsForCompany(c.fieldKeys).includes(channel))) {
      channels.push(channel)
    }
  }
  const mailAddressCompanyNames = matchingCompanies
    .filter((c) => c.fieldKeys.includes('claim_notify_mail_address'))
    .map((c) => c.companyName)
  const faxNumberCompanyNames = matchingCompanies
    .filter((c) => c.fieldKeys.includes('claim_notify_fax') || c.fieldKeys.includes('claim_notify_extra_fax'))
    .map((c) => c.companyName)

  return {
    visible: matchingCompanies.length > 0,
    companyNames: matchingCompanies.map((c) => c.companyName),
    channels,
    mailAddressCompanyNames,
    faxNumberCompanyNames,
  }
}

const NOTIFY_CHANNEL_VALUE_KEYS = ['sms', 'phone', 'mail', 'email', 'fax'] as const

function isClaimNotifyChannelKey(value: string): value is ClaimNotifyChannelKey {
  return (NOTIFY_CHANNEL_VALUE_KEYS as readonly string[]).includes(value)
}

/** notifyChannels / notify_channels 키가 claimData에 한 번도 기록되지 않은 상태(신규·미설정). */
export function isNotifyChannelsUnset(
  claimData: ClaimCaseCommonData['claimData'] | null | undefined,
): boolean {
  if (claimData == null || typeof claimData !== 'object') return true
  return (
    !Object.prototype.hasOwnProperty.call(claimData, 'notifyChannels') &&
    !Object.prototype.hasOwnProperty.call(claimData, 'notify_channels')
  )
}

const LEGACY_NOTIFY_CAMEL_KEYS = [
  'notifyChannelSms',
  'notifyChannelPhone',
  'notifyChannelMail',
  'notifyChannelEmail',
  'notifyChannelFax',
] as const

function isLegacyNotifyStorageFieldKey(key: string): boolean {
  const k = String(key ?? '').trim()
  if (!k || k === 'notifyChannels' || k === 'notify_channels') return false
  if (k === 'claim_notify_channel' || k === 'claim_notify_extra') return true
  if ((LEGACY_NOTIFY_CAMEL_KEYS as readonly string[]).includes(k)) return true
  if (k.startsWith('claim_notify_channel_') || k.startsWith('claim_notify_progress_')) return true
  return false
}

function recordHasLegacyNotifyFieldValues(
  record: Record<string, string> | null | undefined,
): boolean {
  if (record == null || typeof record !== 'object') return false
  for (const [key, value] of Object.entries(record)) {
    if (!isLegacyNotifyStorageFieldKey(key)) continue
    if (String(value ?? '').trim()) return true
  }
  return false
}

export type NotifyChannelDefaultRequestContext = {
  status?: string
  generated?: boolean
  companyOverrides?: Record<string, unknown>
  claimData?: Record<string, string>
}

/** 안내 방법이 notifyChannels 또는 레거시 필드·회사별 저장소에 이미 있는지 */
export function hasStoredNotifyChannelPreference(
  common: ClaimCaseCommonData,
  requests?: readonly NotifyChannelDefaultRequestContext[],
): boolean {
  if (!isNotifyChannelsUnset(common.claimData)) return true
  if (recordHasLegacyNotifyFieldValues(common.claimData)) return true
  if (recordHasLegacyNotifyFieldValues(common.companySpecificFields)) return true
  for (const request of requests ?? []) {
    const overrides = request.companyOverrides ?? {}
    const specific = overrides.companySpecificFields
    if (specific && typeof specific === 'object' && !Array.isArray(specific)) {
      if (recordHasLegacyNotifyFieldValues(specific as Record<string, string>)) return true
    }
    if (recordHasLegacyNotifyFieldValues(request.claimData)) return true
  }
  return false
}

export type NotifyChannelDefaultContext = {
  caseStatus?: string
  entryType?: string
  requests?: readonly NotifyChannelDefaultRequestContext[]
  templateLoading?: boolean
  /** 있으면 summaries 회사 ID 집합이 선택과 일치할 때만 SMS 기본값을 적용한다. */
  selectedCompanyIds?: readonly number[]
}

/** 로드된 양식 요약이 현재 선택 보험사와 같은 세트인지(보험사 변경 직후 stale 요약 가드). */
export function areCompanyFieldSummariesSyncedWithSelection(
  selectedCompanyIds: readonly number[],
  summaries: readonly SelectedCompanyFieldSummary[],
): boolean {
  const expected = [...new Set(selectedCompanyIds.map((id) => Number(id)).filter((id) => id > 0))].sort(
    (a, b) => a - b,
  )
  if (expected.length === 0) return summaries.length === 0
  if (summaries.length !== expected.length) return false
  const loaded = summaries.map((s) => s.companyId).sort((a, b) => a - b)
  if (loaded.some((id) => id <= 0)) return false
  return expected.every((id, index) => loaded[index] === id)
}

/** 서명·문서 생성 이후 claimData 변경 시 서명/PDF 해시가 깨질 수 있는 경우 */
export function shouldProtectNotifyChannelsFromAutoDefault(
  context?: NotifyChannelDefaultContext,
): boolean {
  if (!context) return false
  const caseStatus = String(context.caseStatus ?? '').trim()
  if (caseStatus && caseStatus !== 'draft') return true
  for (const request of context.requests ?? []) {
    const requestStatus = String(request.status ?? 'draft').trim()
    if (requestStatus !== 'draft') return true
    if (request.generated) return true
  }
  return false
}

function shouldSkipNotifyChannelAutoDefault(
  common: ClaimCaseCommonData,
  summaries: SelectedCompanyFieldSummary[],
  context?: NotifyChannelDefaultContext,
): boolean {
  if (context?.templateLoading) return true
  const selectedIds = context?.selectedCompanyIds
  if (
    selectedIds != null &&
    !areCompanyFieldSummariesSyncedWithSelection(selectedIds, summaries)
  ) {
    return true
  }
  if (summaries.length === 0) return true
  if (hasStoredNotifyChannelPreference(common, context?.requests)) return true
  if (shouldProtectNotifyChannelsFromAutoDefault(context)) return true
  return false
}

export function shouldApplyDefaultNotifyChannels(
  common: ClaimCaseCommonData,
  summaries: SelectedCompanyFieldSummary[],
  context?: NotifyChannelDefaultContext,
): boolean {
  const spec = getNotifyChannelSectionSpec(summaries)
  if (!spec.visible || !spec.channels.includes('sms')) return false
  if (shouldSkipNotifyChannelAutoDefault(common, summaries, context)) return false
  return true
}

function readNotifyChannelsRawString(
  claimData: ClaimCaseCommonData['claimData'] | null | undefined,
): string {
  if (claimData == null || typeof claimData !== 'object') return ''
  for (const key of ['notifyChannels', 'notify_channels'] as const) {
    const raw = String(claimData[key] ?? '').trim()
    if (raw) return raw
  }
  return ''
}

export function readNotifyChannelsFromClaimData(
  claimData: ClaimCaseCommonData['claimData'] | null | undefined,
): ClaimNotifyChannelKey[] {
  const raw = readNotifyChannelsRawString(claimData)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => String(item).trim())
        .filter(isClaimNotifyChannelKey)
    }
  } catch {
    /* comma-separated fallback */
  }
  return raw
    .split(/[,;]+/)
    .map((item) => item.trim())
    .filter(isClaimNotifyChannelKey)
}

export function serializeNotifyChannels(channels: readonly ClaimNotifyChannelKey[]): string {
  return JSON.stringify([...channels])
}

/**
 * 안내 방법 섹션이 보이고 아직 미설정인 경우 문자(SMS)를 claimData에 기록한다.
 * 저장·제출·PDF는 claimData를 단일 진실 원천으로 사용한다.
 */
export function withDefaultNotifyChannelsIfNeeded(
  common: ClaimCaseCommonData,
  summaries: SelectedCompanyFieldSummary[],
  context?: NotifyChannelDefaultContext,
): ClaimCaseCommonData {
  if (!shouldApplyDefaultNotifyChannels(common, summaries, context)) {
    return common
  }
  const serialized = serializeNotifyChannels(['sms'])
  return {
    ...common,
    claimData: {
      ...common.claimData,
      notifyChannels: serialized,
      notify_channels: serialized,
    },
  }
}

export type SerializeCommonDataForSaveOptions = {
  companyFieldSummaries?: SelectedCompanyFieldSummary[]
  notifyContext?: NotifyChannelDefaultContext
}

export function serializeCommonDataForSave(
  common: ClaimCaseCommonData,
  options?: SerializeCommonDataForSaveOptions,
): ClaimCaseCommonData {
  const summaries = options?.companyFieldSummaries
  const normalized =
    summaries && summaries.length > 0
      ? withDefaultNotifyChannelsIfNeeded(common, summaries, options?.notifyContext)
      : common
  const serialized = JSON.parse(JSON.stringify(normalized)) as ClaimCaseCommonData
  const minor = isMinorInsuredFromPerson(common.insured ?? {})
  const guardianMode = resolveEffectiveGuardianMode(common)
  if (!String(common.guardianMode ?? '').trim() && guardianMode === 'custom') {
    serialized.guardianMode = 'custom'
  }

  if (!minor) {
    if (!String(common.guardian?.name ?? '').trim()) {
      serialized.guardian = null
    }
    return serialized
  }

  if (guardianMode === 'custom') {
    const guardianName = String(common.guardian?.name ?? '').trim()
    if (!guardianName || isSamePersonIdentity(common.guardian, common.insured)) {
      serialized.guardian = null
    }
    return serialized
  }

  serialized.guardian = null
  const contractorName = String(common.contractor?.name ?? '').trim()
  if (
    guardianMode === 'contractor' &&
    common.guardianConfirmedAsContractor === true &&
    common.contractorMode === 'different' &&
    contractorName &&
    !isSamePersonIdentity(common.contractor, common.insured)
  ) {
    serialized.guardianMode = 'contractor'
    serialized.guardianConfirmedAsContractor = true
    serialized.guardian = null
  }
  return serialized
}

export function toggleClaimCompanySelection(
  selectedIds: number[],
  companyId: number,
  lockedCompanyIds: ReadonlySet<number>,
): number[] {
  if (lockedCompanyIds.has(companyId) && selectedIds.includes(companyId)) {
    return selectedIds
  }
  if (selectedIds.includes(companyId)) {
    return selectedIds.filter((id) => id !== companyId)
  }
  return [...selectedIds, companyId]
}

export function clearClaimCompanySelection(lockedCompanyIds: ReadonlySet<number>): number[] {
  return [...lockedCompanyIds]
}

export function canSelectClaimCompany(ready: boolean, locked: boolean): boolean {
  return ready && !locked
}