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

export function isMinorInsuredFromSsn(ssn: string, referenceDate: Date = new Date()): boolean {
  const age = computeAgeFromSsn(ssn, referenceDate)
  return age != null && age < 19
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

export function defaultGuardianFromCommon(common: ClaimCaseCommonData): ClaimCasePerson {
  const contractor =
    common.contractorMode === 'same' ? common.insured : common.contractor
  return {
    ...contractor,
    relationToInsured: contractor.relationToInsured || '법정대리인',
  }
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

export function serializeCommonDataForSave(common: ClaimCaseCommonData): ClaimCaseCommonData {
  const serialized = JSON.parse(JSON.stringify(common)) as ClaimCaseCommonData
  if (
    isMinorInsuredFromSsn(String(common.insured?.ssn ?? '')) &&
    !String(common.guardian?.name ?? '').trim()
  ) {
    serialized.guardian = defaultGuardianFromCommon(common)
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