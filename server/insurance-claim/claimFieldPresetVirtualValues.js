/**
 * 프리셋 QA용 필드별 가상 입력값 생성 (폼 저장 값 형식과 동일).
 */

import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'
import { shouldSuppressOtherInsuranceOnClaimForm } from './claimFieldValueResolver.js'

const VIRTUAL_CLAIM_NUMBER = '2025-VM-000363'

function placementCheckedValues(field) {
  const placements = Array.isArray(field.placements) ? field.placements : []
  return [
    ...new Set(
      placements
        .map((p) => placementCheckedValue(p))
        .filter((v) => v != null && String(v).trim() !== ''),
    ),
  ]
}

/**
 * QA 가상 미리보기 — multi 체크박스(JSON 배열)에서 체크할 optionValue 목록
 * @param {string[]} values placement 순서의 고유 optionValue
 * @param {string} fieldKey
 * @returns {string[]}
 */
function virtualPreviewNotifyChannelValues(values) {
  if (values.includes('sms')) {
    return ['sms']
  }
  if (values.includes('email')) {
    return ['email']
  }
  return values.length > 0 ? [values[0]] : []
}

function virtualPreviewMultiCheckboxValues(values, fieldKey) {
  const key = String(fieldKey ?? '')
  if (/notify_channel$|notify_extra$/.test(key)) {
    return virtualPreviewNotifyChannelValues(values)
  }
  if (key === 'claim_long_term_care') {
    if (values.includes('none')) {
      return ['none']
    }
    return values.slice(0, Math.min(2, values.length))
  }
  if (key === 'claim_coverage' || /^claim_treatment_detail/.test(key)) {
    if (values.includes('outpatient')) {
      return ['outpatient']
    }
    const medical = values.find((v) => v === 'actual_medical' || v === 'medical')
    if (medical) {
      return [medical]
    }
    return values.slice(0, Math.min(2, values.length))
  }
  return values.slice(0, Math.min(2, values.length))
}

function isMultiCheckboxField(field) {
  const values = placementCheckedValues(field)
  if (values.length <= 2 && values.includes('yes') && values.includes('no')) {
    return false
  }
  if (values.includes('agree') && values.includes('disagree')) {
    return false
  }
  if (values.includes('am') && values.includes('pm')) {
    return false
  }
  const key = String(field.fieldKey ?? '')
  if (
    /notify_target|^claim_type$|other_insurance_status|claim_accident_ampm|claim_vehicle_seat|claim_motorcycle|claim_auto_insurance|claim_medical_aid|claim_intake$|claim_planner_sms/.test(
      key,
    )
  ) {
    return false
  }
  if (/notify_channel|coverage|^claim_other_insurance$|treatment_detail|notify_extra$/.test(key)) {
    return true
  }
  return values.length > 2
}

const ACCOUNT_RELATION_FIELD_KEYS = [
  'account_relation_self',
  'account_relation_spouse',
  'account_relation_parent',
  'account_relation_child',
  'account_relation_sibling',
  'account_relation_other',
]

/** @type {[string, string][]} 첫 키가 QA 미리보기에서 선택되는 쪽 */
const EXCLUSIVE_CHECKBOX_FIELD_PAIRS = [
  ['claim_intake_new', 'claim_intake_additional'],
  ['claim_lump_sum', 'claim_split_payment'],
  ['claim_fx_conversion_skip', 'claim_fx_conversion_apply'],
  ['claim_identity_resident_id', 'claim_identity_driver_license'],
  ['claim_vehicle_driver', 'claim_vehicle_passenger'],
  ['claim_address_home', 'claim_address_work'],
]

/** QA 가상 미리보기 — 질병/상해/교통 이외 claim_type_* 보조 칸은 자동 체크 금지 */
function isAuxiliaryClaimTypeCheckboxFieldKey(fieldKey) {
  const match = String(fieldKey ?? '').match(/^claim_type_(.+)$/)
  if (!match) {
    return false
  }
  const suffix = match[1]
  return suffix !== 'disease' && suffix !== 'injury' && suffix !== 'traffic'
}

/** QA 가상 미리보기 — 상해·통원 시나리오에서 사고유형 세부는 넘어짐만 선택 */
/** QA 가상 미리보기 — 청구 데이터 근거 없이 자동 체크하지 않음 */
const VIRTUAL_PREVIEW_UNCHECKED_FIELD_KEYS = new Set([
  'claim_police_report_yes',
  'claim_police_report_no',
  'claim_industrial_accident_yes',
  'claim_industrial_accident_no',
  'claim_auto_insurance',
  'claim_auto_insurance_yes',
  'claim_auto_insurance_no',
  'claim_motorcycle_insurance',
  'claim_planner_sms',
  'claim_planner_sms_yes',
  'claim_planner_sms_no',
])

const VIRTUAL_ACCIDENT_TYPE_DETAIL_SKIP_KEYS = new Set([
  'claim_accident_traffic_detail',
  'claim_vehicle_seat',
  'claim_motorcycle',
  'claim_accident_repetitive',
  'claim_accident_sport',
  'claim_accident_moving_object',
  'claim_accident_trip',
  'claim_accident_assault',
  'claim_accident_occupation',
  'claim_accident_club',
])

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec | undefined} field
 */
function isVehicleSeatDriverPassengerField(field) {
  if (!field || String(field.fieldKey ?? '') !== 'claim_vehicle_seat') return false
  const placements = Array.isArray(field.placements) ? field.placements : []
  return placements.some((p) => {
    const v = String(p.optionValue ?? p.checkedValue ?? '')
    return v === 'driver' || v === 'passenger'
  })
}

/** 넘어짐(trip)·낙상(fall)이 둘 다 있는 양식(예: KB doc120) */
function hasAccidentTripAndFallFields(formFieldKeys) {
  return (
    formFieldKeys?.has('claim_accident_trip') === true &&
    formFieldKeys?.has('claim_accident_fall') === true
  )
}

/**
 * @param {string} fieldKey
 */
function isVirtualPreviewClaimReasonFieldKey(fieldKey) {
  if (/^claim_treatment_/.test(fieldKey)) return true
  if (/^claim_coverage_/.test(fieldKey)) return true
  return /^claim_accident_(death|disability|diagnosis|surgery|inpatient|outpatient|annuity)$/.test(
    fieldKey,
  )
}

/**
 * @param {Set<string> | undefined} formFieldKeys
 * @returns {Set<string> | null} null이면 청구사유 배타 규칙 미적용(기존 동작)
 */
function virtualPreviewClaimReasonWinnerKeys(formFieldKeys) {
  if (!formFieldKeys?.size) return null
  if (formFieldKeys.has('claim_accident_outpatient')) {
    const winners = new Set(['claim_accident_outpatient'])
    if (formFieldKeys.has('claim_coverage_actual_medical')) {
      winners.add('claim_coverage_actual_medical')
    }
    return winners
  }
  if (formFieldKeys.has('claim_accident_inpatient')) {
    return new Set(['claim_accident_inpatient'])
  }
  if (formFieldKeys.has('claim_accident_diagnosis')) {
    return new Set(['claim_accident_diagnosis'])
  }
  return null
}

/**
 * @param {Set<string> | undefined} formFieldKeys
 * @returns {string | null}
 */
function accountRelationWinnerKey(formFieldKeys) {
  if (!formFieldKeys?.size) return null
  const present = ACCOUNT_RELATION_FIELD_KEYS.filter((k) => formFieldKeys.has(k))
  if (present.length <= 1) return null
  return present[0]
}

const NOTIFY_OPTION_SUFFIX_PRIORITY = ['_sms', '_email', '_phone', '_mail', '_fax']
const NOTIFY_TARGET_SUFFIX_PRIORITY = ['_insured', '_contractor', '_beneficiary', '_other']
const EXCLUSIVE_NOTIFY_EXCLUDED_SUFFIXES = ['_refuse', '_none']

/** @returns {string | null} */
function exclusiveBooleanGroupWinner(fieldKey, formFieldKeys) {
  if (!formFieldKeys?.size) return null
  const key = String(fieldKey ?? '')

  const notifyMatch = key.match(/^(claim_notify_(?:channel|progress|result|extra))_(.+)$/)
  if (notifyMatch) {
    const prefix = notifyMatch[1]
    if (EXCLUSIVE_NOTIFY_EXCLUDED_SUFFIXES.some((s) => key.endsWith(s))) {
      return null
    }
    const siblings = [...formFieldKeys].filter(
      (k) =>
        k.startsWith(`${prefix}_`) &&
        !EXCLUSIVE_NOTIFY_EXCLUDED_SUFFIXES.some((s) => k.endsWith(s)),
    )
    if (siblings.length <= 1) return null
    for (const suffix of NOTIFY_OPTION_SUFFIX_PRIORITY) {
      const found = siblings.find((k) => k.endsWith(suffix))
      if (found) return found
    }
    return siblings.sort()[0]
  }

  const targetMatch = key.match(/^claim_notify_target_(.+)$/)
  if (targetMatch) {
    const siblings = [...formFieldKeys].filter((k) => k.startsWith('claim_notify_target_'))
    if (siblings.length <= 1) return null
    for (const suffix of NOTIFY_TARGET_SUFFIX_PRIORITY) {
      const found = siblings.find((k) => k.endsWith(suffix))
      if (found) return found
    }
    return siblings.sort()[0]
  }

  return null
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 */
function virtualPreviewSingleCheckboxValue(field, fieldKey) {
  const checked = placementCheckedValues(field)
  const key = String(fieldKey ?? '')
  if (key === 'claim_type' && checked.includes('injury')) {
    return 'injury'
  }
  if (key === 'claim_treatment' && checked.includes('outpatient')) {
    return 'outpatient'
  }
  if (key === 'claim_coverage') {
    const medical = checked.find((v) => v === 'actual_medical' || v === 'medical')
    if (medical) return medical
    if (checked.includes('outpatient')) return 'outpatient'
  }
  return checked[0] ?? 'yes'
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 */
function virtualPreviewYesNoCheckboxValue(field, fieldKey) {
  const checked = placementCheckedValues(field)
  const key = String(fieldKey ?? '')
  if (
    key === 'claim_motorcycle' &&
    checked.includes('yes') &&
    checked.includes('no')
  ) {
    return 'no'
  }
  return null
}


/**
 * @param {string} fieldKey
 * @param {Set<string> | undefined} formFieldKeys
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec | undefined} [field]
 * @returns {boolean} true면 이 필드는 가상값에서 체크하지 않음
 */
function shouldSkipAccountRelationWithoutSelf(fieldKey, formFieldKeys) {
  if (!String(fieldKey ?? '').startsWith('account_relation_')) {
    return false
  }
  if (!formFieldKeys?.size || formFieldKeys.has('account_relation_self')) {
    return false
  }
  return ACCOUNT_RELATION_FIELD_KEYS.some((k) => formFieldKeys.has(k))
}

function shouldSkipExclusiveCheckboxVirtual(fieldKey, formFieldKeys, field) {
  if (!formFieldKeys?.size) return false

  if (VIRTUAL_PREVIEW_UNCHECKED_FIELD_KEYS.has(fieldKey)) {
    return true
  }

  if (shouldSkipAccountRelationWithoutSelf(fieldKey, formFieldKeys)) {
    return true
  }

  if (isAuxiliaryClaimTypeCheckboxFieldKey(fieldKey)) {
    return true
  }

  if (fieldKey.endsWith('_yes')) {
    const noKey = `${fieldKey.slice(0, -4)}_no`
    if (formFieldKeys.has(noKey)) return false
  }
  if (fieldKey.endsWith('_no')) {
    const yesKey = fieldKey.replace(/_no$/, '_yes')
    if (formFieldKeys.has(yesKey)) return true
  }
  if (fieldKey === 'claim_other_auto_insurer_1' && formFieldKeys.has('claim_other_auto_insurer_2')) {
    return true
  }

  if (fieldKey.startsWith('account_relation_')) {
    const winner = accountRelationWinnerKey(formFieldKeys)
    if (winner && fieldKey !== winner) return true
  }

  // KB doc120: claim_intake_additional 좌표가 청구사유 '납입면제' 칸과 겹침 → 통원 QA에서만 미체크
  if (
    hasAccidentTripAndFallFields(formFieldKeys) &&
    formFieldKeys.has('claim_intake_additional') &&
    fieldKey === 'claim_intake_additional'
  ) {
    return true
  }

  // KB doc120: claim_intake_new 는 청구사유 'FNB' 칸(x=350.5)과 겹침 → trip·fall 동시 양식에서 미체크
  if (
    hasAccidentTripAndFallFields(formFieldKeys) &&
    formFieldKeys.has('claim_intake_new') &&
    fieldKey === 'claim_intake_new'
  ) {
    return true
  }

  for (const [preferred, alternate] of EXCLUSIVE_CHECKBOX_FIELD_PAIRS) {
    if (!formFieldKeys.has(preferred) || !formFieldKeys.has(alternate)) continue
    if (fieldKey === preferred) return false
    if (fieldKey === alternate) return true
  }

  if (formFieldKeys.has('claim_type_injury')) {
    if (fieldKey === 'claim_type_disease' || fieldKey === 'claim_type_traffic') {
      return true
    }
  }

  const notifyGroupWinner = exclusiveBooleanGroupWinner(fieldKey, formFieldKeys)
  if (notifyGroupWinner && fieldKey !== notifyGroupWinner) {
    return true
  }
  if (EXCLUSIVE_NOTIFY_EXCLUDED_SUFFIXES.some((s) => fieldKey.endsWith(s))) {
    const prefixMatch = fieldKey.match(/^(claim_notify_(?:channel|progress|result|extra))_/)
    if (prefixMatch) {
      const prefix = prefixMatch[1]
      const hasSiblings = [...formFieldKeys].some(
        (k) => k.startsWith(`${prefix}_`) && !EXCLUSIVE_NOTIFY_EXCLUDED_SUFFIXES.some((s) => k.endsWith(s)),
      )
      if (hasSiblings) return true
    }
  }

  if (fieldKey === 'claim_intake_additional') {
    return true
  }

  if (fieldKey === 'claim_accident_fall' && formFieldKeys.has('claim_accident_trip')) {
    return true
  }

  // KB doc120 등 trip·fall 동시 양식: 좌표가 반복작업 칸과 겹쳐 QA 미리보기에서만 미체크
  if (
    fieldKey === 'claim_auto_insurance' &&
    hasAccidentTripAndFallFields(formFieldKeys)
  ) {
    return true
  }

  if (VIRTUAL_ACCIDENT_TYPE_DETAIL_SKIP_KEYS.has(fieldKey)) {
    if (fieldKey === 'claim_vehicle_seat' && isVehicleSeatDriverPassengerField(field)) {
      return false
    }
    if (fieldKey === 'claim_accident_trip' && formFieldKeys.has('claim_accident_trip')) {
      return false
    }
    // KB doc120: claim_motorcycle 는 보행자 세부; 그 외 양식은 이륜차 항목 → trip·fall 양식에서만 미체크
    if (
      (fieldKey === 'claim_motorcycle' || fieldKey === 'claim_accident_traffic_detail') &&
      !hasAccidentTripAndFallFields(formFieldKeys)
    ) {
      return false
    }
    return true
  }

  const claimReasonWinners = virtualPreviewClaimReasonWinnerKeys(formFieldKeys)
  if (claimReasonWinners && isVirtualPreviewClaimReasonFieldKey(fieldKey)) {
    return !claimReasonWinners.has(fieldKey)
  }

  return false
}

const VIRTUAL_PREVIEW_NAME_HONG = '가상홍길동'
const VIRTUAL_PREVIEW_JOB_PLACEHOLDER = '가상직장·가상직무'

/** @param {string} fieldKey @param {string} [label] */
function virtualPreviewHaystack(fieldKey, label) {
  return `${fieldKey} ${label ?? ''}`
}

/**
 * QA 가상 미리보기 — 조건부·선택 입력 칸은 공란(실제 청구 시에만 채움).
 * @param {string} fieldKey
 * @param {string} [label]
 * @param {string} fieldType
 */
function virtualPreviewShouldLeaveEmpty(fieldKey, label, fieldType) {
  const key = String(fieldKey ?? '')
  const hay = virtualPreviewHaystack(key, label)

  if (/vehicle_seat_other/.test(key)) {
    return true
  }
  if (key === 'claim_coverage_exclusion') {
    return true
  }
  if (key === 'claim_coverage_other' && fieldType !== 'checkbox') {
    return true
  }
  if (/disease_code|diagnosis_code|질병.*분류/.test(hay)) {
    return true
  }
  if (/delegator|delegate|위임/.test(hay)) {
    return true
  }
  if (/english|영문/.test(hay)) {
    return true
  }
  if (/nationality|국적|residence_country|실거주국|residence_address|실거주\s*주소/.test(hay)) {
    return true
  }
  if (/driver_license|운전면허/.test(hay)) {
    return true
  }
  if (/workplace|직장명/.test(hay)) {
    return true
  }
  return false
}

/** @param {string} fieldKey @param {string} [label] */
function virtualPreviewIsNameLikeField(fieldKey, label) {
  if (virtualPreviewShouldLeaveEmpty(fieldKey, label, 'text')) {
    return false
  }
  const hay = virtualPreviewHaystack(fieldKey, label)
  if (/victim|피해자/.test(hay)) {
    return false
  }
  return /(?:^|_)(name)(?:_|$)|성명|이름/.test(hay)
}

/** @param {string} fieldKey @param {string} [label] */
function virtualPreviewIsJobLikeField(fieldKey, label) {
  const hay = virtualPreviewHaystack(fieldKey, label)
  if (/workplace|직장명/.test(hay)) {
    return false
  }
  return /\bjob\b|직업|직장\/직무|직장·직무|업종/.test(hay)
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 * @param {{ consentAgree?: boolean | 'mixed' | 'none', fieldIndex?: number, formFieldKeys?: Set<string> }} [options]
 */
export function virtualValueForPresetField(field, options = {}) {
  const fieldType = String(field.fieldType ?? 'text')
  const fieldKey = String(field.fieldKey ?? '')
  const mapping = field.dataMapping ?? {}
  const presetFields = Array.isArray(options.fields) ? options.fields : undefined

  if (fieldType === 'signature') {
    return null
  }

  if (mapping.dataSourceType === 'customer') {
    return null
  }

  if (
    shouldSuppressOtherInsuranceOnClaimForm(fieldKey, field, presetFields) &&
    fieldKey !== 'claim_auto_debit'
  ) {
    return ''
  }

  if (fieldType === 'checkbox') {
    const checked = placementCheckedValues(field)
    if (checked.length === 0) {
      return 'yes'
    }
    if (mapping.consentChoice === true || (checked.includes('agree') && checked.includes('disagree'))) {
      return 'agree'
    }
    if (isMultiCheckboxField(field)) {
      if (shouldSkipExclusiveCheckboxVirtual(fieldKey, options.formFieldKeys, field)) {
        return ''
      }
      return JSON.stringify(virtualPreviewMultiCheckboxValues(checked, fieldKey))
    }
    const yesNoValue = virtualPreviewYesNoCheckboxValue(field, fieldKey)
    if (yesNoValue !== null) {
      if (shouldSkipExclusiveCheckboxVirtual(fieldKey, options.formFieldKeys, field)) {
        return ''
      }
      return yesNoValue
    }
    if (shouldSkipExclusiveCheckboxVirtual(fieldKey, options.formFieldKeys, field)) {
      return ''
    }
    return virtualPreviewSingleCheckboxValue(field, fieldKey)
  }

  if (/claim_number|consent_.*claim_number/i.test(fieldKey)) {
    return VIRTUAL_CLAIM_NUMBER
  }

  if (field.textOutput?.mode === 'segments' && field.textOutput?.valueKind === 'datetime') {
    return '2025-12-02T14:35:00'
  }

  if (field.textOutput?.mode === 'segments' && field.textOutput?.valueKind === 'date') {
    return '2025-12-02'
  }

  if (/written_date|작성일자|작성일/i.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '2025-12-02'
  }

  if (/first_visit|_issue_date$|issue_date/.test(fieldKey)) {
    return '2025-12-02'
  }

  if (/accident_datetime|사고.*일시/i.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '2025-12-02T14:35:00'
  }

  if (fieldType === 'date') {
    return '2025-12-02'
  }

  if (fieldType === 'textarea' || /description|경위|content/i.test(fieldKey)) {
    return '가상 치료경위: QA 검증용 여러 줄\n2025-12-02 내원 후 통원 치료.'
  }

  if (/hospital_name|병원/.test(fieldKey)) {
    return '가상대학병원'
  }
  if (/hospital_department|진료과/.test(fieldKey)) {
    return '가상내과'
  }
  if (/vehicle_number|차량번호/.test(fieldKey)) {
    return '12가3456'
  }
  if (fieldKey === 'claim_vehicle_seat') {
    return 'driver'
  }
  if (/vehicle_seat_other/.test(fieldKey)) {
    return ''
  }
  if (/auto_insurer|보험회사/.test(fieldKey)) {
    return '가상손보'
  }
  if (/auto_manager|담당/.test(fieldKey)) {
    return '가상담당'
  }
  if (fieldKey === 'claim_auto_phone') {
    return '02-1234567'
  }
  if (/auto_phone/.test(fieldKey)) {
    return '0212345678'
  }
  if (/claim_policy_number|policy_number/i.test(`${fieldKey} ${field.label ?? ''}`)) {
    return 'VP-0000-0001'
  }
  if (/claim_victim_name|victim_name/i.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '가상피해자'
  }
  if (/victim_phone|피해자.*연락|victim.*phone/i.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '01012345678'
  }
  if (/notify_extra_email/.test(fieldKey)) {
    return 'virtual@test.example'
  }
  if (/notify_extra_fax|claim_notify_fax/.test(fieldKey)) {
    return '0212345678'
  }
  if (/claim_notify_email/.test(fieldKey)) {
    return 'virtual@test.example'
  }
  if (/claim_notify_mail/.test(fieldKey)) {
    return '서울시 가상구 우편로 3'
  }
  if (/notify_extra_phone/.test(fieldKey)) {
    return '0319876543'
  }
  if (/bank_name/.test(fieldKey)) {
    return '가상은행'
  }
  if (/account_number/.test(fieldKey)) {
    return '00123456789012'
  }
  if (/account_holder/.test(fieldKey)) {
    return '가상홍길동'
  }
  if (/account_relation/.test(fieldKey)) {
    return '본인'
  }
  if (/intake_additional|추가접수/.test(`${fieldKey} ${field.label ?? ''}`)) {
    return ''
  }
  if (/claim_partial|일부청구/.test(`${fieldKey} ${field.label ?? ''}`)) {
    return ''
  }
  if (/other_insurance_other|타보험 기타/.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '가상단체보험'
  }
  const fieldLabel = field.label ?? ''
  if (virtualPreviewShouldLeaveEmpty(fieldKey, fieldLabel, fieldType)) {
    return ''
  }
  if (/diagnosis|진단명/.test(fieldKey) && !/diagnosis_code|disease_code/.test(fieldKey)) {
    return '가상요통'
  }
  if (/accident_place|사고장소/.test(fieldKey)) {
    return '가상사고장소'
  }
  if (
    fieldKey === 'claim_applicant_ssn' ||
    fieldKey === 'payment_account_holder_ssn' ||
    fieldKey === 'claim_applicant_name' ||
    fieldKey === 'claim_guardian_name'
  ) {
    return null
  }
  if (fieldKey === 'signature_guardian') {
    return null
  }
  if (/^insured_|^contractor_|^payment_/.test(fieldKey)) {
    return null
  }
  if (/claim_notify_phone|notify_phone/.test(fieldKey)) {
    return '01055556666'
  }

  if (virtualPreviewIsNameLikeField(fieldKey, fieldLabel)) {
    return VIRTUAL_PREVIEW_NAME_HONG
  }
  if (virtualPreviewIsJobLikeField(fieldKey, fieldLabel)) {
    return VIRTUAL_PREVIEW_JOB_PLACEHOLDER
  }

  return ''
}