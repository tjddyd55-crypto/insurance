/**
 * 프리셋 QA용 필드별 가상 입력값 생성 (폼 저장 값 형식과 동일).
 */

import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'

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

/**
 * @param {string} fieldKey
 * @param {Set<string> | undefined} formFieldKeys
 * @returns {boolean} true면 이 필드는 가상값에서 체크하지 않음
 */
function shouldSkipExclusiveCheckboxVirtual(fieldKey, formFieldKeys) {
  if (!formFieldKeys?.size) return false

  if (fieldKey.endsWith('_yes')) {
    const noKey = `${fieldKey.slice(0, -4)}_no`
    if (formFieldKeys.has(noKey)) return false
  }
  if (fieldKey.endsWith('_no')) {
    const yesKey = fieldKey.replace(/_no$/, '_yes')
    if (formFieldKeys.has(yesKey)) return true
  }

  if (fieldKey.startsWith('account_relation_')) {
    const winner = accountRelationWinnerKey(formFieldKeys)
    if (winner && fieldKey !== winner) return true
  }

  for (const [preferred, alternate] of EXCLUSIVE_CHECKBOX_FIELD_PAIRS) {
    if (!formFieldKeys.has(preferred) || !formFieldKeys.has(alternate)) continue
    if (fieldKey === preferred) return false
    if (fieldKey === alternate) return true
  }

  return false
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec} field
 * @param {{ consentAgree?: boolean | 'mixed' | 'none', fieldIndex?: number, formFieldKeys?: Set<string> }} [options]
 */
export function virtualValueForPresetField(field, options = {}) {
  const fieldType = String(field.fieldType ?? 'text')
  const fieldKey = String(field.fieldKey ?? '')
  const mapping = field.dataMapping ?? {}

  if (fieldType === 'signature') {
    return null
  }

  if (mapping.dataSourceType === 'customer') {
    return null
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
      return JSON.stringify(checked.slice(0, Math.min(2, checked.length)))
    }
    const baseCheckboxValue = checked[0] ?? 'yes'
    if (shouldSkipExclusiveCheckboxVirtual(fieldKey, options.formFieldKeys)) {
      return ''
    }
    return baseCheckboxValue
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
    return '가상기타좌석'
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
    return 'VM-363-ADD-001'
  }
  if (/claim_partial|일부청구/.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '일부청구 QA'
  }
  if (/other_insurance_other|타보험 기타/.test(`${fieldKey} ${field.label ?? ''}`)) {
    return '가상단체보험'
  }
  if (/diagnosis|진단명/.test(fieldKey)) {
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

  return '가상값'
}