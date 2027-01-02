/**
 * 보험청구 전용 좌표 필드 값 해석기.
 * 일반 PDF 엔진의 customer mapping 스키마는 변경하지 않고, 청구 생성 경로에서만 호출한다.
 */
import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'
import { seoulYmd } from '../lib/seoulCalendarDate.js'
import { isInsuredMinorAtKstToday, signatureRoleFromFieldSpec } from './claimSignerRoles.js'

const GROUP_KEY_ALIASES = {
  insured: ['insured_', 'policyholder_', 'customer_', '피보험'],
  contractor: ['contractor_', 'secondary_', '계약자'],
  claim: ['claim_', 'accident_', 'treatment_'],
  payment: ['payment_', 'account_'],
  signature: ['signature_', 'sign_'],
}

const CLAIM_TYPE_LABELS = {
  disease: '질병',
  injury: '상해',
  traffic: '교통사고',
}

const ACCOUNT_TYPE_LABELS = {
  normal: '일반',
  auto_debit: '자동이체',
}

const ACCIDENT_DATETIME_OR_PLACE_FIELD_KEYS = new Set([
  'claim_accident_datetime',
  'claim_accident_date',
  'claim_accident_place',
  'accident_datetime',
  'accident_date',
  'accident_place',
])

const DESCRIPTION_FIELD_KEYS = new Set([
  'claim_description',
  'description',
  'claim_accident_content',
  'accident_content',
  'treatment_content',
  'claim_treatment_content',
])

const NOTIFY_TARGET_CHECKBOX_KEYS = new Set([
  'claim_notify_target',
  'claim_notify_target_insured',
  'claim_notify_target_contractor',
  'claim_notify_target_other',
])

const NOTIFY_CONTACT_FIELD_KEYS = new Set([
  'claim_notify_name',
  'claim_notify_extra_phone',
  'claim_notify_phone',
  'account_relation',
  'payment_account_relation',
])

const PLANNER_SMS_FIELD_KEYS = new Set(['claim_planner_sms', 'claim_planner_sms_yes', 'claim_planner_sms_no'])

const BENEFICIARY_CLAIMANT_NOTIFY_NAME_LABEL = /수익자\s*\/\s*청구인/

const NOTIFY_RELATION_LABEL_PATTERN = /보상안내.*관계/

/** 청구서 PDF 출력에서 항상 공란 — 프리셋·DB 좌표는 유지 (spec t1085) */
const OTHER_INSURANCE_CLAIM_OUTPUT_EXEMPT_KEYS = new Set([
  'claim_coverage_other',
  'claim_type_other',
  'claim_notify_target_other',
  'claim_vehicle_seat_other',
  'account_relation_other',
  'claim_treatment_other',
  'claim_use_prior_payment_account',
  'claim_group_insurance',
])

const OTHER_INSURANCE_LABEL_SUPPRESS_PATTERN =
  /타보험|타사\s*실손|타사실손|타사보험|다른\s*보험/

/** 청구서 PDF — 자동차보험(타보험과 동일 정책) 처리 여부·보험사 등 라벨 억제 */
const AUTO_INSURANCE_CLAIM_OUTPUT_LABEL_PATTERN =
  /자동차\s*보험|자동차\s*\/\s*산재/

/**
 * 라이나생명 doc130: claim_other_insurance_yes/no 는 '참고사항' 행(유지계약 심사·지급 요청) 체크박스다.
 * 키 이름만 타보험으로 되어 있어 타보험 억제 대상에서 제외한다.
 * @param {Array<{ fieldKey?: string, placements?: Array<{ y?: number }> }>} fields
 */
function isLinaDoc130MisnamedReferenceOtherInsuranceForm(fields) {
  const keys = formFieldKeySet(fields)
  if (
    !keys.has('claim_other_insurance_yes') ||
    !keys.has('claim_medical_aid_yes') ||
    !keys.has('claim_medical_aid_no')
  ) {
    return false
  }
  if (keys.has('claim_police_report_yes')) {
    return false
  }
  const otherYes = fields.find((f) => f.fieldKey === 'claim_other_insurance_yes')
  const y = otherYes?.placements?.[0]?.y
  if (y == null) {
    return false
  }
  return Math.abs(Number(y) - 278.4) <= 4
}

const LINA_DOC130_REFERENCE_OTHER_INSURANCE_KEYS = new Set([
  'claim_other_insurance_yes',
  'claim_other_insurance_no',
])

const LINA_DOC130_AUTO_INSURANCE_SUPPRESS_KEYS = new Set([
  'claim_auto_insurance_yes',
  'claim_auto_insurance_no',
])

const DB_LIFE_DOC116_MISPLACED_NOTIFY_KEYS = new Set([
  'claim_notify_channel_sms',
  'claim_notify_channel_mail',
  'claim_notify_channel_email',
])

function isDbLifeDoc116MisplacedNotifyForm(fields) {
  const keys = formFieldKeySet(fields)
  if (!keys.has('claim_notify_channel_sms') || !keys.has('claim_medical_aid')) {
    return false
  }
  const sms = fields.find((f) => f.fieldKey === 'claim_notify_channel_sms')
  const p = sms?.placements?.[0]
  if (!p) {
    return false
  }
  return Math.abs(Number(p.x) - 209) <= 4 && Math.abs(Number(p.y) - 218.4) <= 4
}

/**
 * BNP파리바카디프생명 doc94: claim_medical_aid 는 라벨만 의료급여이고 좌표는 안내방법 SMS 체크다.
 * 의료급여 출력 공란 처리 시 SMS 체크가 사라지므로 claim_medical_aid 는 억제하지 않는다.
 * @param {Array<{ fieldKey?: string, placements?: Array<{ x?: number, y?: number }> }>} fields
 */
function isBnpCardifDoc94MisplacedMedicalAidForm(fields) {
  const keys = formFieldKeySet(fields)
  if (!keys.has('claim_medical_aid') || !keys.has('claim_notify_channel_sms')) {
    return false
  }
  const medicalAid = fields.find((f) => f.fieldKey === 'claim_medical_aid')
  const p = medicalAid?.placements?.[0]
  if (!p) {
    return false
  }
  return Math.abs(Number(p.x) - 36.4) <= 4 && Math.abs(Number(p.y) - 226.7) <= 4
}

function applyLinaDoc130AndDbDoc116OutputRules(out, fields) {
  if (isLinaDoc130MisnamedReferenceOtherInsuranceForm(fields)) {
    for (const key of LINA_DOC130_AUTO_INSURANCE_SUPPRESS_KEYS) {
      if (key in out) {
        out[key] = ''
      }
    }
  }
  if (isDbLifeDoc116MisplacedNotifyForm(fields)) {
    for (const key of DB_LIFE_DOC116_MISPLACED_NOTIFY_KEYS) {
      if (key in out) {
        out[key] = ''
      }
    }
  }
}

/**
 * 청구서(documentType !== consent_form)에서 타보험·타사 실손 관련 칸은 PDF에 찍지 않는다.
 * @param {string} fieldKey
 * @param {{ label?: string }} [field]
 * @param {Array<{ fieldKey?: string, placements?: Array<{ y?: number }> }>} [fields] 양식 판별용(라이나 doc130 예외)
 */
export function shouldSuppressOtherInsuranceOnClaimForm(fieldKey, field, fields) {
  const key = String(fieldKey ?? '').trim()
  if (!key || OTHER_INSURANCE_CLAIM_OUTPUT_EXEMPT_KEYS.has(key)) {
    return false
  }
  if (/^claim_auto_/.test(key)) {
    return key !== 'claim_auto_debit'
  }
  if (/^claim_other_insurance/.test(key) || /^claim_other_auto_insurer/.test(key)) {
    if (
      fields &&
      isLinaDoc130MisnamedReferenceOtherInsuranceForm(fields) &&
      LINA_DOC130_REFERENCE_OTHER_INSURANCE_KEYS.has(key)
    ) {
      return false
    }
    return true
  }
  const label = String(field?.label ?? '')
  if (OTHER_INSURANCE_LABEL_SUPPRESS_PATTERN.test(label)) {
    return true
  }
  return AUTO_INSURANCE_CLAIM_OUTPUT_LABEL_PATTERN.test(label)
}

/**
 * @param {Record<string, string>} out
 * @param {Array<{ fieldKey?: string, label?: string }>} fields
 */
function applyClaimFormOtherInsuranceOutputSuppression(out, fields) {
  for (const field of fields) {
    const key = String(field?.fieldKey ?? '').trim()
    if (!key || !(key in out)) {
      continue
    }
    if (shouldSuppressOtherInsuranceOnClaimForm(key, field, fields)) {
      out[key] = ''
    }
  }
}

const MEDICAL_AID_CLAIM_OUTPUT_KEY_PATTERN = /^claim_medical_aid(_yes|_no)?$/
const MEDICAL_AID_LABEL_SUPPRESS_PATTERN = /수급권자|의료급여/

/**
 * 청구서에서 의료급여(의료비) 수급권자 예/아니오 체크는 PDF에 찍지 않는다.
 * @param {string} fieldKey
 * @param {{ label?: string }} [field]
 * @param {Array<{ fieldKey?: string, placements?: Array<{ x?: number, y?: number }> }>} [fields] 양식 판별용(BNP doc94 예외)
 */
export function shouldSuppressMedicalAidOnClaimForm(fieldKey, field, fields) {
  const key = String(fieldKey ?? '').trim()
  if (
    fields &&
    isBnpCardifDoc94MisplacedMedicalAidForm(fields) &&
    key === 'claim_medical_aid'
  ) {
    return false
  }
  if (MEDICAL_AID_CLAIM_OUTPUT_KEY_PATTERN.test(key)) {
    return true
  }
  const label = String(field?.label ?? '')
  if (label && MEDICAL_AID_LABEL_SUPPRESS_PATTERN.test(label) && /^claim_/.test(key)) {
    return true
  }
  return false
}

/**
 * @param {Record<string, string>} out
 * @param {Array<{ fieldKey?: string, label?: string }>} fields
 */
function applyClaimFormMedicalAidOutputSuppression(out, fields) {
  for (const field of fields) {
    const key = String(field?.fieldKey ?? '').trim()
    if (!key || !(key in out)) {
      continue
    }
    if (shouldSuppressMedicalAidOnClaimForm(key, field, fields)) {
      out[key] = ''
    }
  }
}

/** 교통사고(claimType=traffic)일 때만 PDF에 찍는 청구서 전용 상세 필드 */
const TRAFFIC_ONLY_DETAIL_FIELD_KEYS = new Set([
  'claim_vehicle_seat',
  'claim_vehicle_seat_other',
  'claim_vehicle_number',
  'claim_motorcycle',
  'claim_motorcycle_owner',
  'claim_auto_insurance',
  'claim_auto_insurance_yes',
  'claim_auto_insurance_no',
  'claim_auto_insurer',
  'claim_auto_manager',
  'claim_auto_phone',
  'claim_traffic_accident',
  'claim_vehicle_driver',
  'claim_vehicle_passenger',
])

/** KB doc120 사고유형 세부 칸 (trip + traffic_detail 공존 양식에서만 규칙 B 적용) */
const KB_DOC120_ACCIDENT_DETAIL_KEYS = new Set([
  'claim_accident_traffic_detail',
  'claim_vehicle_seat',
  'claim_motorcycle',
  'claim_accident_repetitive',
  'claim_accident_sport',
  'claim_accident_moving_object',
  'claim_accident_trip',
  'claim_accident_fall',
  'claim_accident_assault',
  'claim_accident_occupation',
  'claim_accident_club',
])

function formFieldKeySet(fields) {
  return new Set(
    (Array.isArray(fields) ? fields : [])
      .map((f) => String(f?.fieldKey ?? '').trim())
      .filter(Boolean),
  )
}

function isKbDoc120AccidentDetailForm(fields) {
  const keys = formFieldKeySet(fields)
  return keys.has('claim_accident_trip') && keys.has('claim_accident_traffic_detail')
}

function isAiaDoc148TrafficRoleForm(fields) {
  const keys = formFieldKeySet(fields)
  return (
    keys.has('claim_traffic_accident') &&
    keys.has('claim_vehicle_driver') &&
    keys.has('claim_vehicle_passenger')
  )
}

/** 메트라이프 doc132: 실손 필드가 연금 분할 칸(y~692)에만 있고 청구사유 행과 겹침 */
function shouldSuppressMetlifePensionRowActualMedical(fields) {
  const keys = formFieldKeySet(fields)
  if (
    !keys.has('claim_coverage_actual_medical') ||
    !keys.has('claim_accident_outpatient') ||
    !keys.has('claim_accident_surgery')
  ) {
    return false
  }
  const surgery = fields.find((f) => f.fieldKey === 'claim_accident_surgery')
  const coverage = fields.find((f) => f.fieldKey === 'claim_coverage_actual_medical')
  const surgY = surgery?.placements?.[0]?.y
  const cov = coverage?.placements?.[0]
  if (surgY == null || !cov) {
    return false
  }
  if (Math.abs(Number(surgY) - 692.4) > 6) {
    return false
  }
  return Number(cov.x) > 450 && Math.abs(Number(cov.y) - 692.4) <= 6
}

function normalizeSingleCheckboxValue(value) {
  if (value == null || value === '') {
    return ''
  }
  if (Array.isArray(value)) {
    const first = value.find((v) => v != null && String(v).trim() !== '')
    return first == null ? '' : String(first).trim()
  }
  const s = String(value).trim()
  if (s.startsWith('[')) {
    try {
      const parsed = JSON.parse(s)
      if (Array.isArray(parsed)) {
        const first = parsed.find((v) => v != null && String(v).trim() !== '')
        return first == null ? '' : String(first).trim()
      }
    } catch {
      /* ignore */
    }
  }
  if (s.includes(',')) {
    const first = s
      .split(',')
      .map((part) => part.trim())
      .find(Boolean)
    return first ?? ''
  }
  return s
}

/**
 * @param {Record<string, string>} out
 * @param {Array<{ fieldKey?: string }>} fields
 * @param {string} claimType
 */
function applyClaimFormTrafficAndAccidentDetailRules(out, fields, claimType) {
  const kbDoc120 = isKbDoc120AccidentDetailForm(fields)
  const aiaTrafficRow = isAiaDoc148TrafficRoleForm(fields)
  const suppressActualMedical = shouldSuppressMetlifePensionRowActualMedical(fields)

  if (claimType !== 'traffic') {
    for (const key of TRAFFIC_ONLY_DETAIL_FIELD_KEYS) {
      if (kbDoc120 && (key === 'claim_vehicle_seat' || key === 'claim_motorcycle')) {
        continue
      }
      if (key in out) {
        out[key] = ''
      }
    }
  }

  if (kbDoc120) {
    if (claimType === 'disease') {
      for (const key of KB_DOC120_ACCIDENT_DETAIL_KEYS) {
        if (key in out) {
          out[key] = ''
        }
      }
    } else if (claimType === 'traffic') {
      for (const key of KB_DOC120_ACCIDENT_DETAIL_KEYS) {
        if (key === 'claim_accident_traffic_detail') {
          continue
        }
        if (key in out) {
          out[key] = ''
        }
      }
      const trafficDetailField = fields.find((f) => f?.fieldKey === 'claim_accident_traffic_detail')
      if (trafficDetailField && 'claim_accident_traffic_detail' in out) {
        out.claim_accident_traffic_detail = defaultCheckedValueForField(trafficDetailField)
      }
    } else if (claimType === 'injury') {
      for (const key of KB_DOC120_ACCIDENT_DETAIL_KEYS) {
        if (key === 'claim_vehicle_seat' || key === 'claim_motorcycle') {
          continue
        }
        if (key in out) {
          out[key] = ''
        }
      }
    }
  }

  if (claimType === 'traffic' && aiaTrafficRow) {
    if ('claim_vehicle_driver' in out) {
      out.claim_vehicle_driver = ''
    }
    if ('claim_vehicle_passenger' in out) {
      out.claim_vehicle_passenger = ''
    }
  }

  if (claimType === 'traffic' && 'claim_vehicle_seat' in out) {
    out.claim_vehicle_seat = normalizeSingleCheckboxValue(out.claim_vehicle_seat)
  }

  if (suppressActualMedical && 'claim_coverage_actual_medical' in out) {
    out.claim_coverage_actual_medical = ''
  }
}

function resolvedClaimType(claimData) {
  const data = claimData && typeof claimData === 'object' ? claimData : {}
  const raw =
    valueByKey(data, 'claimType') ||
    valueByKey(data, 'claim_type') ||
    valueByKey(data, 'type')
  return String(raw ?? '').trim()
}

/** 사고일시·장소는 상해·교통사고에서만 찍는다(질병·미선택은 공란 — spec t952 §7). */
function accidentFieldsAllowedForClaim(claimData) {
  const t = resolvedClaimType(claimData)
  return t === 'injury' || t === 'traffic'
}

function shouldBlankAccidentFieldForDisease(fieldKey, claimData) {
  if (accidentFieldsAllowedForClaim(claimData)) {
    return false
  }
  const key = String(fieldKey ?? '').trim()
  return ACCIDENT_DATETIME_OR_PLACE_FIELD_KEYS.has(key)
}

function placementOptionOrCheckedValues(field) {
  const placements = Array.isArray(field?.placements) ? field.placements : []
  const values = new Set()
  for (const placement of placements) {
    const checked = placementCheckedValue(placement)
    if (checked) {
      values.add(String(checked).trim())
    }
    const option = placement?.optionValue
    if (option != null && String(option).trim() !== '') {
      values.add(String(option).trim())
    }
  }
  return values
}

function resolveUnifiedClaimTypeCheckboxValue(claimType, field) {
  if (!claimType) {
    return ''
  }
  if (claimType === 'disease' || claimType === 'injury') {
    return claimType
  }
  if (claimType === 'traffic') {
    const options = placementOptionOrCheckedValues(field)
    if (options.has('traffic')) {
      return 'traffic'
    }
    if (options.has('injury')) {
      return 'injury'
    }
    return 'traffic'
  }
  return claimType
}

function resolveClaimTypeCheckboxValue(fieldKey, claimType, field, formHasTrafficField) {
  const match = String(fieldKey ?? '').match(/^claim_type_(.+)$/)
  if (!match) {
    return null
  }
  const suffix = match[1]
  if (!claimType) {
    return ''
  }
  if (suffix === 'disease') {
    return claimType === 'disease' ? defaultCheckedValueForField(field) : ''
  }
  if (suffix === 'injury') {
    return claimType === 'injury' || (claimType === 'traffic' && !formHasTrafficField)
      ? defaultCheckedValueForField(field)
      : ''
  }
  if (suffix === 'traffic') {
    return claimType === 'traffic' ? defaultCheckedValueForField(field) : ''
  }
  // claim_type_other · property · liability 등 보조 유형 — 질병/상해/교통 선택 시 체크 금지
  return ''
}

function resolvedNotifyTarget(claimData) {
  const data = claimData && typeof claimData === 'object' ? claimData : {}
  return String(valueByKey(data, 'notifyTarget') || valueByKey(data, 'notify_target') || '').trim()
}

function defaultCheckedValueForField(field) {
  const placements = Array.isArray(field?.placements) ? field.placements : []
  const first = placements[0]
  if (first) {
    const fromPlacement = placementCheckedValue(first)
    if (fromPlacement) {
      return fromPlacement
    }
  }
  return 'yes'
}

/**
 * @param {string} fieldKey
 * @param {{ placements?: Array<object> }} field
 * @param {object} claimData
 * @returns {string | null} null = 이 필드는 처리하지 않음(레거시 동작 유지)
 */
function notifyPdfTarget(notifyTarget) {
  const raw = String(notifyTarget ?? '').trim()
  if (raw === 'planner') {
    return 'other'
  }
  return raw
}

function placementNearCoords(placement, x, y, tolerance = 4) {
  if (!placement) {
    return false
  }
  return Math.abs(Number(placement.x) - x) <= tolerance && Math.abs(Number(placement.y) - y) <= tolerance
}

/**
 * 오배치된 claim_notify_target_* — 좌표는 유지하되 PDF 체크는 항상 공란.
 * @param {string} fieldKey
 * @param {{ placements?: Array<{ x?: number, y?: number }> }} field
 */
function isMisplacedNotifyTargetCheckboxField(fieldKey, field) {
  const key = String(fieldKey ?? '')
  const p = field?.placements?.[0]
  if (!p) {
    return false
  }
  if (key === 'claim_notify_target_insured') {
    if (placementNearCoords(p, 531.6, 203.6)) {
      return true
    }
    if (placementNearCoords(p, 36.2, 236.4)) {
      return true
    }
    if (placementNearCoords(p, 81.5, 89.2)) {
      return true
    }
  }
  if (key === 'claim_notify_target_contractor' && placementNearCoords(p, 135.9, 89.2)) {
    return true
  }
  return false
}

/**
 * @param {Array<{ fieldKey?: string, placements?: Array<object> }>} fields
 */
function formHasNotifyTargetOtherOption(fields) {
  const keys = formFieldKeySet(fields)
  if (keys.has('claim_notify_target_other')) {
    return true
  }
  const unified = fields.find((f) => f.fieldKey === 'claim_notify_target')
  if (!unified) {
    return false
  }
  const placements = Array.isArray(unified.placements) ? unified.placements : []
  return placements.some((p) => placementCheckedValue(p) === 'other')
}

/**
 * @param {{ fieldKey?: string, label?: string }} field
 * @param {Array<{ fieldKey?: string, placements?: Array<object> }>} fields
 */
function isOtherOnlyNotifyNameField(field, fields) {
  if (String(field?.fieldKey ?? '') !== 'claim_notify_name') {
    return false
  }
  if (!formHasNotifyTargetOtherOption(fields)) {
    return false
  }
  return /기타/.test(String(field?.label ?? ''))
}

function isBeneficiaryClaimantNotifyNameField(field) {
  if (String(field?.fieldKey ?? '') !== 'claim_notify_name') {
    return false
  }
  return BENEFICIARY_CLAIMANT_NOTIFY_NAME_LABEL.test(String(field?.label ?? ''))
}

/**
 * @param {string} fieldKey
 * @param {{ label?: string, placements?: Array<{ x?: number, y?: number }> }} field
 * @param {Array<{ fieldKey?: string, placements?: Array<object> }>} fields
 */
function isNotifyCompensationRelationField(fieldKey, field, fields) {
  if (!formHasNotifyTargetOtherOption(fields)) {
    return false
  }
  const key = String(fieldKey ?? '')
  if (key !== 'account_relation' && key !== 'payment_account_relation') {
    return false
  }
  const label = String(field?.label ?? '')
  if (NOTIFY_RELATION_LABEL_PATTERN.test(label)) {
    return true
  }
  const p = field?.placements?.[0]
  if (key === 'account_relation' && placementNearCoords(p, 481, 615.5)) {
    return true
  }
  return false
}

function buildNotifyTargetPersonDetails(input) {
  const claimData = input.claimData ?? {}
  const insured = input.insuredSnapshot ?? {}
  const contractor =
    input.contractorSameAsInsured === false && input.contractorSnapshot
      ? input.contractorSnapshot
      : insured
  const plannerSnap = input.plannerSnapshot ?? input.agentSnapshot ?? {}

  const plannerName = text(
    valueByKey(claimData, 'plannerName') ||
      valueByKey(claimData, 'planner_name') ||
      valueByKey(plannerSnap, 'name') ||
      valueByKey(claimData, 'notifyName') ||
      valueByKey(claimData, 'notify_name'),
  )
  const plannerPhone = text(
    valueByKey(claimData, 'plannerPhone') ||
      valueByKey(claimData, 'planner_phone') ||
      valueByKey(plannerSnap, 'phone') ||
      valueByKey(claimData, 'notifyPhone') ||
      valueByKey(claimData, 'notify_phone'),
  )
  const otherName = text(
    valueByKey(claimData, 'notifyName') ||
      valueByKey(claimData, 'notify_name') ||
      valueByKey(claimData, 'claim_notify_name'),
  )
  const otherPhone = text(
    valueByKey(claimData, 'notifyPhone') ||
      valueByKey(claimData, 'notify_phone') ||
      valueByKey(claimData, 'notify_extra_phone') ||
      valueByKey(claimData, 'claim_notify_phone') ||
      valueByKey(claimData, 'claim_notify_extra_phone'),
  )

  return { insured, contractor, plannerName, plannerPhone, otherName, otherPhone }
}

function resolveNotifyTargetRelationValue(notifyTarget, claimData) {
  if (notifyTarget === 'insured' || notifyTarget === 'contractor') {
    return ''
  }
  if (notifyTarget === 'planner') {
    return (
      text(valueByKey(claimData, 'notifyRelation') || valueByKey(claimData, 'notify_relation')) || '설계사'
    )
  }
  if (notifyTarget === 'other') {
    return text(valueByKey(claimData, 'notifyRelation') || valueByKey(claimData, 'notify_relation'))
  }
  return ''
}

function resolveNotifyTargetExtraPhoneValue(notifyTarget, claimData, plannerPhone, otherPhone) {
  const explicit =
    valueByKey(claimData, 'claim_notify_extra_phone') || valueByKey(claimData, 'notify_extra_phone')
  if (explicit) {
    return text(explicit)
  }
  if (notifyTarget === 'other') {
    return otherPhone
  }
  if (notifyTarget === 'planner') {
    return plannerPhone
  }
  return ''
}

function resolveNotifyTargetPhoneValue(notifyTarget, insured, contractor, plannerPhone, otherPhone) {
  if (notifyTarget === 'insured') {
    return valueByKey(insured, 'phone')
  }
  if (notifyTarget === 'contractor') {
    return valueByKey(contractor, 'phone')
  }
  if (notifyTarget === 'planner') {
    return plannerPhone
  }
  if (notifyTarget === 'other') {
    return otherPhone
  }
  return ''
}

function resolveNotifyTargetNameValue(notifyTarget, field, fields, insured, contractor, plannerName, otherName) {
  if (isOtherOnlyNotifyNameField(field, fields)) {
    if (notifyTarget === 'insured' || notifyTarget === 'contractor') {
      return ''
    }
    if (notifyTarget === 'planner') {
      return plannerName
    }
    if (notifyTarget === 'other') {
      return otherName
    }
    return ''
  }
  if (notifyTarget === 'insured') {
    return valueByKey(insured, 'name')
  }
  if (notifyTarget === 'contractor') {
    return valueByKey(contractor, 'name')
  }
  if (notifyTarget === 'planner') {
    return plannerName
  }
  if (notifyTarget === 'other') {
    return otherName
  }
  return ''
}

/**
 * @param {string} fieldKey
 * @param {{ label?: string, dataMapping?: object, placements?: Array<object> }} field
 * @param {object} input
 * @param {Array<{ fieldKey?: string, label?: string, placements?: Array<object> }>} fields
 * @returns {string | null} null = notifyTarget 미지정·비보상안내 필드 → 기존 해석 유지
 */
function resolveNotifyTargetDerivedFieldValue(fieldKey, field, input, fields) {
  const key = String(fieldKey ?? '')
  if (!NOTIFY_CONTACT_FIELD_KEYS.has(key)) {
    return null
  }
  if (key === 'claim_notify_name' && isBeneficiaryClaimantNotifyNameField(field)) {
    const claimData = input.claimData ?? {}
    const explicit = text(valueByKey(claimData, 'claim_notify_name'))
    if (explicit) {
      return explicit
    }
    const beneficiary = input.beneficiarySnapshot ?? {}
    const insured = input.insuredSnapshot ?? {}
    return text(valueByKey(beneficiary, 'name') || valueByKey(insured, 'name'))
  }

  const notifyTarget = resolvedNotifyTarget(input.claimData ?? {})
  if (!notifyTarget) {
    return null
  }

  const claimData = input.claimData ?? {}
  const { insured, contractor, plannerName, plannerPhone, otherName, otherPhone } =
    buildNotifyTargetPersonDetails(input)

  if (isNotifyCompensationRelationField(key, field, fields)) {
    return resolveNotifyTargetRelationValue(notifyTarget, claimData)
  }

  if (key === 'claim_notify_name') {
    return resolveNotifyTargetNameValue(
      notifyTarget,
      field,
      fields,
      insured,
      contractor,
      plannerName,
      otherName,
    )
  }
  if (key === 'claim_notify_phone') {
    return resolveNotifyTargetPhoneValue(notifyTarget, insured, contractor, plannerPhone, otherPhone)
  }
  if (key === 'claim_notify_extra_phone') {
    return resolveNotifyTargetExtraPhoneValue(notifyTarget, claimData, plannerPhone, otherPhone)
  }
  return null
}

/**
 * @param {string} fieldKey
 * @param {{ placements?: Array<object> }} field
 * @param {object} claimData
 * @returns {string | null}
 */
function resolveNotifyPlannerSmsValue(fieldKey, field, claimData) {
  const key = String(fieldKey ?? '')
  if (!PLANNER_SMS_FIELD_KEYS.has(key)) {
    return null
  }
  const notifyTarget = resolvedNotifyTarget(claimData)
  if (!notifyTarget) {
    return null
  }
  if (notifyTarget === 'planner') {
    if (key === 'claim_planner_sms') {
      const placements = Array.isArray(field.placements) ? field.placements : []
      for (const placement of placements) {
        const checked = placementCheckedValue(placement)
        if (checked === 'yes') {
          return 'yes'
        }
      }
      return 'yes'
    }
    if (key === 'claim_planner_sms_yes') {
      return defaultCheckedValueForField(field)
    }
    if (key === 'claim_planner_sms_no') {
      return ''
    }
  }
  return ''
}

function resolveNotifyTargetCheckboxValue(fieldKey, field, claimData, fields) {
  const key = String(fieldKey ?? '')
  if (!NOTIFY_TARGET_CHECKBOX_KEYS.has(key)) {
    return null
  }
  if (isMisplacedNotifyTargetCheckboxField(key, field)) {
    return ''
  }
  const notifyTarget = resolvedNotifyTarget(claimData)
  if (!notifyTarget) {
    return null
  }

  const pdfTarget = notifyPdfTarget(notifyTarget)
  const hasOtherOption = formHasNotifyTargetOtherOption(fields)

  if (key === 'claim_notify_target') {
    const placements = Array.isArray(field.placements) ? field.placements : []
    for (const placement of placements) {
      const checked = placementCheckedValue(placement)
      if (checked && checked === pdfTarget) {
        return checked
      }
    }
    return ''
  }

  const selectedKeyByTarget = {
    insured: 'claim_notify_target_insured',
    contractor: 'claim_notify_target_contractor',
    other: 'claim_notify_target_other',
  }
  const selectedFieldKey = selectedKeyByTarget[pdfTarget]
  if (!selectedFieldKey) {
    return ''
  }
  if (pdfTarget === 'other' && !hasOtherOption) {
    return ''
  }
  if (key === selectedFieldKey) {
    return defaultCheckedValueForField(field)
  }
  return ''
}

/**
 * @param {string} fieldKey
 * @param {{ placements?: Array<object> }} field
 * @param {object} paymentData
 * @returns {string | null}
 */
function resolveAutoDebitCheckboxValue(fieldKey, field, paymentData) {
  if (String(fieldKey ?? '') !== 'claim_auto_debit') {
    return null
  }
  const type = String(valueByKey(paymentData ?? {}, 'accountType') || 'auto_debit').trim()
  if (type === 'auto_debit') {
    return defaultCheckedValueForField(field)
  }
  return ''
}

const IDENTITY_TYPE_CHECKBOX_KEYS = new Set([
  'claim_identity_resident_id',
  'claim_identity_driver_license',
  'claim_identity_alien_card',
  'claim_identity_domestic_residence',
])

const IDENTITY_TYPE_BY_CHECKBOX_KEY = {
  claim_identity_resident_id: 'resident_id',
  claim_identity_driver_license: 'driver_license',
  claim_identity_alien_card: 'alien_card',
  claim_identity_domestic_residence: 'domestic_residence',
}

const ACCOUNT_RELATION_CHECKBOX_SUFFIX_TO_CATEGORY = {
  account_relation_self: 'self',
  account_relation_spouse: 'spouse',
  account_relation_parent: 'parent',
  account_relation_child: 'child',
  account_relation_sibling: 'sibling',
  account_relation_other: 'other',
}

const NOTIFY_CHANNEL_SUFFIX_TOKENS = new Map([
  ['claim_notify_channel_sms', 'sms'],
  ['claim_notify_progress_sms', 'sms'],
  ['claim_notify_channel_phone', 'phone'],
  ['claim_notify_progress_phone', 'phone'],
  ['claim_notify_channel_mail', 'mail'],
  ['claim_notify_progress_mail', 'mail'],
  ['claim_notify_channel_email', 'email'],
  ['claim_notify_progress_email', 'email'],
  ['claim_notify_channel_fax', 'fax'],
])

const MULTI_NOTIFY_CHANNEL_FIELD_KEYS = new Set(['claim_notify_channel', 'claim_notify_extra'])

/** 현대해상 등 통합 claim_notify_channel 5번째 칸은 PDF상 거부(fax 토큰과 좌표만 공유) */
const UNIFIED_CLAIM_NOTIFY_CHANNEL_TOKENS = new Set(['sms', 'phone', 'mail', 'email'])

function mergedClaimFieldsRecord(input) {
  const claimData = input.claimData ?? {}
  const specific =
    claimData.companySpecificFields && typeof claimData.companySpecificFields === 'object'
      ? claimData.companySpecificFields
      : {}
  const merged = { ...claimData, ...specific }
  delete merged.companySpecificFields
  return merged
}

function resolvedIdentityType(merged) {
  return text(valueByKey(merged, 'identityType') || valueByKey(merged, 'identity_type'))
}

function resolvedIdentityIssueDate(merged) {
  return text(
    valueByKey(merged, 'identityIssueDate') ||
      valueByKey(merged, 'identity_issue_date') ||
      valueByKey(merged, 'resident_id_issue_date') ||
      valueByKey(merged, 'driver_license_issue_date') ||
      valueByKey(merged, 'alien_card_issue_date'),
  )
}

function normalizeSsnDigits(ssn) {
  return String(ssn ?? '').replace(/\D/g, '')
}

function personsSameNameAndSsn(a, b) {
  const an = text(a?.name)
  const bn = text(b?.name)
  const as = normalizeSsnDigits(a?.ssn)
  const bs = normalizeSsnDigits(b?.ssn)
  if (!an && !as) {
    return false
  }
  return an === bn && as === bs && as.length > 0
}

/** 수취계좌 예금주 ↔ 스냅샷 인물: holder SSN 없으면 이름만, 양쪽 SSN 있으면 불일치 시 비매칭 */
function paymentHolderMatchesPerson(holder, person) {
  const hn = text(holder?.name).trim()
  const pn = text(person?.name).trim()
  const hs = normalizeSsnDigits(holder?.ssn)
  const ps = normalizeSsnDigits(person?.ssn)
  if (!hn && !hs) {
    return false
  }
  if (!pn && !ps) {
    return false
  }
  if (hs.length > 0 && ps.length > 0) {
    if (hs !== ps) {
      return false
    }
    if (hn && pn && hn !== pn) {
      return false
    }
    return true
  }
  if (!hn || !pn) {
    return false
  }
  return hn === pn
}

function beneficiaryMatchesInsured(input) {
  const beneficiary = input.beneficiarySnapshot
  if (!snapshotHasPerson(beneficiary)) {
    return true
  }
  return personsSameNameAndSsn(beneficiary, input.insuredSnapshot ?? {})
}

function beneficiaryMatchesContractor(input) {
  if (input.contractorSameAsInsured !== false || !input.contractorSnapshot) {
    return false
  }
  const beneficiary = input.beneficiarySnapshot
  if (!snapshotHasPerson(beneficiary)) {
    return false
  }
  return personsSameNameAndSsn(beneficiary, input.contractorSnapshot)
}

/**
 * @param {string} relationText
 * @returns {'' | 'self' | 'spouse' | 'parent' | 'child' | 'sibling' | 'other'}
 */
export function categorizeRelationToInsured(relationText) {
  const t = text(relationText)
  if (!t) {
    return ''
  }
  if (t === '본인') {
    return 'self'
  }
  if (/배우자|남편|아내|처/.test(t)) {
    return 'spouse'
  }
  if (/부모|부$|모$|아버지|어머니/.test(t)) {
    return 'parent'
  }
  if (/자녀|아들|딸/.test(t)) {
    return 'child'
  }
  if (/형제|자매|남매|오빠|언니|형$|누나|동생/.test(t)) {
    return 'sibling'
  }
  return 'other'
}

function paymentHolderModeIsSet(payment) {
  const raw = payment?.holderMode
  return raw != null && String(raw).trim() !== ''
}

function inferRelationToInsuredForPaymentHolder(holder, input) {
  if (!holder) {
    return ''
  }
  const insured = input.insuredSnapshot ?? {}
  if (paymentHolderMatchesPerson(holder, insured)) {
    return '본인'
  }
  const matchedRelations = []
  if (input.contractorSameAsInsured === false && input.contractorSnapshot) {
    const contractor = input.contractorSnapshot
    if (paymentHolderMatchesPerson(holder, contractor)) {
      matchedRelations.push(text(valueByKey(contractor, 'relationToInsured')))
    }
  }
  const beneficiary = input.beneficiarySnapshot
  if (snapshotHasPerson(beneficiary) && paymentHolderMatchesPerson(holder, beneficiary)) {
    matchedRelations.push(text(valueByKey(beneficiary, 'relationToInsured')))
  }
  if (matchedRelations.length === 0) {
    return text(holder.relationToInsured) || ''
  }
  const unique = [...new Set(matchedRelations)]
  if (unique.length > 1) {
    return ''
  }
  return unique[0]
}

function resolvePaymentRelationFromHolderMode(input) {
  const payment = input.paymentData ?? {}
  const mode = String(payment.holderMode).trim()
  const insured = input.insuredSnapshot ?? {}
  const contractor =
    input.contractorSameAsInsured === false && input.contractorSnapshot
      ? input.contractorSnapshot
      : insured
  const beneficiary = snapshotHasPerson(input.beneficiarySnapshot)
    ? input.beneficiarySnapshot
    : insured

  if (mode === 'insured') {
    const holder = paymentAccountHolderPerson(payment)
    if (holder && text(payment.accountHolder) && !paymentHolderMatchesPerson(holder, insured)) {
      return inferRelationToInsuredForPaymentHolder(holder, input)
    }
    return '본인'
  }
  if (mode === 'contractor') {
    if (personsSameNameAndSsn(contractor, insured)) {
      return '본인'
    }
    const contractorRelation = text(valueByKey(contractor, 'relationToInsured'))
    if (contractorRelation) {
      return contractorRelation
    }
    return inferRelationToInsuredForPaymentHolder(paymentAccountHolderPerson(payment), input)
  }
  if (mode === 'beneficiary') {
    if (personsSameNameAndSsn(beneficiary, insured)) {
      return '본인'
    }
    const beneficiaryRelation = text(valueByKey(beneficiary, 'relationToInsured'))
    if (beneficiaryRelation) {
      return beneficiaryRelation
    }
    return inferRelationToInsuredForPaymentHolder(paymentAccountHolderPerson(payment), input)
  }
  if (mode === 'custom') {
    return inferRelationToInsuredForPaymentHolder(paymentAccountHolderPerson(payment), input)
  }
  return ''
}

function resolvePaymentRelationText(input) {
  const payment = input.paymentData ?? {}
  const holderRelation = text(valueByKey(payment, 'holderRelation'))
  if (holderRelation) {
    return holderRelation
  }
  if (paymentHolderModeIsSet(payment)) {
    return resolvePaymentRelationFromHolderMode(input)
  }
  const beneficiary = input.beneficiarySnapshot ?? {}
  const beneficiaryRelation = text(valueByKey(beneficiary, 'relationToInsured'))
  if (beneficiaryRelation) {
    return beneficiaryRelation
  }
  if (beneficiaryMatchesInsured(input)) {
    return '본인'
  }
  if (input.contractorSameAsInsured === false && input.contractorSnapshot) {
    const contractorRelation = text(valueByKey(input.contractorSnapshot, 'relationToInsured'))
    if (contractorRelation && beneficiaryMatchesContractor(input)) {
      return contractorRelation
    }
  }
  return ''
}

function identitySelectionExplicitlyEmpty(merged) {
  if (!merged || typeof merged !== 'object') {
    return false
  }
  if ('identityType' in merged && !text(merged.identityType)) {
    return true
  }
  if ('identity_type' in merged && !text(merged.identity_type)) {
    return true
  }
  return false
}

function formHasAccountRelationOtherOnSameRow(fields, accountRelationField) {
  const otherField = fields.find((f) => f.fieldKey === 'account_relation_other')
  if (!otherField || !accountRelationField) {
    return false
  }
  const y0 = accountRelationField.placements?.[0]?.y
  const y1 = otherField.placements?.[0]?.y
  if (y0 == null || y1 == null) {
    return false
  }
  return Math.abs(Number(y0) - Number(y1)) <= 15
}

function explicitMergedFieldValue(merged, fieldKey) {
  return text(valueByKey(merged, fieldKey))
}

/**
 * @param {string} fieldKey
 * @param {{ placements?: Array<object> }} field
 * @param {object} input
 * @returns {string | null}
 */
function resolveIdentityFieldValue(fieldKey, field, input) {
  const key = String(fieldKey ?? '')
  const merged = mergedClaimFieldsRecord(input)
  const identityType = resolvedIdentityType(merged)
  const issueDate = resolvedIdentityIssueDate(merged)
  const issuer = text(valueByKey(merged, 'identityIssuer') || valueByKey(merged, 'identity_issuer'))
  const driverNumber = text(
    valueByKey(merged, 'driverLicenseNumber') || valueByKey(merged, 'driver_license_number'),
  )
  const driverSerial = text(
    valueByKey(merged, 'driverLicenseSerial') || valueByKey(merged, 'driver_license_serial'),
  )
  const alienNumber = text(
    valueByKey(merged, 'alienCardNumber') || valueByKey(merged, 'alien_card_number'),
  )
  const alienSerial = text(
    valueByKey(merged, 'alienCardSerial') || valueByKey(merged, 'alien_card_serial'),
  )
  const domesticNumber = text(
    valueByKey(merged, 'domesticResidenceNumber') ||
      valueByKey(merged, 'domestic_residence_number'),
  )
  const residentNumber = text(
    valueByKey(merged, 'residentIdNumber') || valueByKey(merged, 'resident_id_number'),
  )
  const ssnFallback =
    valueByKey(input.beneficiarySnapshot ?? {}, 'ssn') ||
    valueByKey(input.insuredSnapshot ?? {}, 'ssn')

  if (IDENTITY_TYPE_CHECKBOX_KEYS.has(key)) {
    const want = IDENTITY_TYPE_BY_CHECKBOX_KEY[key]
    if (identityType === want) {
      return defaultCheckedValueForField(field)
    }
    return ''
  }

  const allowExplicit = !identityType && !identitySelectionExplicitlyEmpty(merged)

  if (key === 'claim_resident_id_issue_date') {
    if (identityType === 'resident_id') {
      return issueDate || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_driver_license_issue_date') {
    if (identityType === 'driver_license') {
      return issueDate || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_alien_card_issue_date') {
    if (identityType === 'alien_card') {
      return issueDate || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_identity_issue_date' || key === 'claim_identity_issuer') {
    if (!identityType) {
      if (key === 'claim_identity_issue_date') {
        return allowExplicit ? explicitMergedFieldValue(merged, key) || issueDate : ''
      }
      return allowExplicit ? explicitMergedFieldValue(merged, key) || issuer : ''
    }
    if (key === 'claim_identity_issue_date') {
      return issueDate || explicitMergedFieldValue(merged, key)
    }
    return issuer || explicitMergedFieldValue(merged, key)
  }
  if (key === 'claim_driver_license_number') {
    if (identityType === 'driver_license') {
      return driverNumber || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_driver_license_serial') {
    if (identityType === 'driver_license') {
      return driverSerial || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_alien_card_number') {
    if (identityType === 'alien_card') {
      return alienNumber || ssnFallback || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_alien_card_serial') {
    if (identityType === 'alien_card') {
      return alienSerial || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_resident_id_number') {
    if (identityType === 'resident_id') {
      return residentNumber || ssnFallback || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }
  if (key === 'claim_domestic_residence_number') {
    if (identityType === 'domestic_residence') {
      return domesticNumber || ssnFallback || explicitMergedFieldValue(merged, key)
    }
    if (allowExplicit) {
      return explicitMergedFieldValue(merged, key)
    }
    return ''
  }

  return null
}

function isIdentityFieldKey(fieldKey) {
  const key = String(fieldKey ?? '')
  if (IDENTITY_TYPE_CHECKBOX_KEYS.has(key)) {
    return true
  }
  return (
    key === 'claim_resident_id_issue_date' ||
    key === 'claim_driver_license_issue_date' ||
    key === 'claim_alien_card_issue_date' ||
    key === 'claim_identity_issue_date' ||
    key === 'claim_identity_issuer' ||
    key === 'claim_driver_license_number' ||
    key === 'claim_driver_license_serial' ||
    key === 'claim_alien_card_number' ||
    key === 'claim_alien_card_serial' ||
    key === 'claim_resident_id_number' ||
    key === 'claim_domestic_residence_number'
  )
}

/**
 * @param {string} fieldKey
 * @param {{ placements?: Array<object> }} field
 * @param {object} input
 * @param {Array<{ fieldKey?: string, placements?: Array<object> }>} fields
 * @returns {string | null}
 */
function resolveAccountRelationFieldValue(fieldKey, field, input, fields) {
  const key = String(fieldKey ?? '')
  const categoryKey = ACCOUNT_RELATION_CHECKBOX_SUFFIX_TO_CATEGORY[key]
  const relationText = resolvePaymentRelationText(input)
  if (!relationText) {
    return null
  }
  const category = categorizeRelationToInsured(relationText)

  if (categoryKey) {
    if (String(field.fieldType ?? '') !== 'checkbox') {
      return null
    }
    if (category && category === categoryKey) {
      return defaultCheckedValueForField(field)
    }
    return ''
  }

  if (key !== 'account_relation' && key !== 'payment_account_relation') {
    return null
  }

  if (formHasAccountRelationOtherOnSameRow(fields, field)) {
    return category === 'other' ? relationText : ''
  }
  return relationText
}

function isAccountRelationFieldKey(fieldKey) {
  const key = String(fieldKey ?? '')
  if (ACCOUNT_RELATION_CHECKBOX_SUFFIX_TO_CATEGORY[key]) {
    return true
  }
  return key === 'account_relation' || key === 'payment_account_relation'
}

/**
 * @param {object} merged
 * @returns {string[] | null} null = notify channels not set in intake
 */
function parseNotifyChannels(merged) {
  const raw = merged.notifyChannels ?? merged.notify_channels
  if (raw == null) {
    return null
  }
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim().toLowerCase()).filter(Boolean)
  }
  const str = String(raw).trim()
  if (!str) {
    return []
  }
  try {
    const parsed = JSON.parse(str)
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item).trim().toLowerCase()).filter(Boolean)
    }
  } catch {
    /* plain */
  }
  return str
    .split(/[,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
}

function notifyChannelTokenSelected(channels, token) {
  if (!channels || !token) {
    return false
  }
  return channels.includes(token)
}

function resolveMultiNotifyChannelValue(field, channels) {
  if (!channels || channels.length === 0) {
    return ''
  }
  const placements = Array.isArray(field.placements) ? field.placements : []
  const selected = []
  for (const placement of placements) {
    const option = placementCheckedValue(placement)
    if (option && notifyChannelTokenSelected(channels, option)) {
      selected.push(option)
    }
  }
  if (selected.length === 0) {
    return ''
  }
  if (selected.length === 1) {
    return selected[0]
  }
  return JSON.stringify(selected)
}

/**
 * @param {string} fieldKey
 * @param {{ placements?: Array<object> }} field
 * @param {object} input
 * @returns {string | null}
 */
function resolveNotifyChannelFieldValue(fieldKey, field, input) {
  const key = String(fieldKey ?? '')
  if (key === 'claim_notify_email') {
    return null
  }

  const merged = mergedClaimFieldsRecord(input)
  const channels = parseNotifyChannels(merged)
  const channelsUnset = channels == null

  if (MULTI_NOTIFY_CHANNEL_FIELD_KEYS.has(key)) {
    if (channelsUnset) {
      return explicitMergedFieldValue(merged, key) || null
    }
    let effectiveChannels = channels
    if (key === 'claim_notify_channel') {
      effectiveChannels = channels.filter((token) => UNIFIED_CLAIM_NOTIFY_CHANNEL_TOKENS.has(token))
    }
    const resolved = resolveMultiNotifyChannelValue(field, effectiveChannels)
    return resolved
  }

  const suffixToken = NOTIFY_CHANNEL_SUFFIX_TOKENS.get(key)
  if (suffixToken) {
    if (channelsUnset) {
      return null
    }
    return notifyChannelTokenSelected(channels, suffixToken) ? defaultCheckedValueForField(field) : ''
  }

  if (key === 'claim_notify_fax' || key === 'claim_notify_extra_fax') {
    const explicit = text(
      valueByKey(merged, 'notifyFax') ||
        valueByKey(merged, 'claim_notify_fax') ||
        valueByKey(merged, 'notify_fax'),
    )
    if (channelsUnset) {
      return explicit || null
    }
    if (notifyChannelTokenSelected(channels, 'fax')) {
      return explicit
    }
    return ''
  }

  if (key === 'claim_notify_mail_address') {
    const explicit = text(
      valueByKey(merged, 'notifyMailAddress') ||
        valueByKey(merged, 'claim_notify_mail_address') ||
        valueByKey(merged, 'notify_mail_address'),
    )
    if (channelsUnset) {
      return explicit || null
    }
    if (notifyChannelTokenSelected(channels, 'mail')) {
      return explicit
    }
    return ''
  }

  return null
}

function isNotifyChannelFieldKey(fieldKey) {
  const key = String(fieldKey ?? '')
  if (key === 'claim_notify_email') {
    return false
  }
  if (MULTI_NOTIFY_CHANNEL_FIELD_KEYS.has(key)) {
    return true
  }
  if (NOTIFY_CHANNEL_SUFFIX_TOKENS.has(key)) {
    return true
  }
  if (key === 'claim_notify_fax' || key === 'claim_notify_extra_fax' || key === 'claim_notify_mail_address') {
    return true
  }
  return false
}

function shouldBlankForAttachmentInputMode(fieldKey, claimData) {
  const data = claimData && typeof claimData === 'object' ? claimData : {}
  const key = String(fieldKey ?? '')

  const placeMode = String(
    valueByKey(data, 'accidentPlaceInputMode') || valueByKey(data, 'accident_place_input_mode') || '',
  ).trim()
  if (placeMode === 'attachment' && ACCIDENT_DATETIME_OR_PLACE_FIELD_KEYS.has(key) && key.includes('place')) {
    return true
  }

  const descMode = String(
    valueByKey(data, 'descriptionInputMode') || valueByKey(data, 'description_input_mode') || '',
  ).trim()
  if (descMode === 'attachment' && DESCRIPTION_FIELD_KEYS.has(key)) {
    return true
  }

  return false
}

function text(value) {
  return value == null ? '' : String(value)
}

function snakeToCamel(key) {
  return key.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase())
}

function camelToSnake(key) {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
}

function valueByKey(record, key) {
  if (!record || typeof record !== 'object') {
    return ''
  }
  const candidates = [key, snakeToCamel(key), camelToSnake(key)]
  const seen = new Set()
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) {
      continue
    }
    seen.add(candidate)
    const direct = record[candidate]
    if (direct != null && String(direct).trim() !== '') {
      return text(direct)
    }
  }
  return ''
}

function resolveFieldGroup(fieldKey) {
  const key = String(fieldKey ?? '')
  for (const [group, prefixes] of Object.entries(GROUP_KEY_ALIASES)) {
    const prefix = prefixes.find((item) => key.startsWith(item))
    if (prefix) {
      return { group, field: key.slice(prefix.length) }
    }
  }
  return { group: 'insured', field: key }
}

function snapshotHasPerson(snap) {
  if (!snap || typeof snap !== 'object') {
    return false
  }
  return Boolean(text(snap.name) || text(snap.ssn) || text(snap.residentRegistrationNumber))
}

function paymentAccountHolderPerson(paymentData) {
  const payment = paymentData ?? {}
  const name = text(payment.accountHolder)
  const ssn = text(payment.holderSsn)
  if (!name && !ssn) {
    return null
  }
  return {
    name,
    ssn,
    phone: text(payment.holderPhone),
    address: text(payment.holderAddress),
    job: text(payment.holderJob),
    relationToInsured: text(payment.holderRelation),
  }
}

function pickPersonSnapshot(input, fieldKey, mapping) {
  const insured = input.insuredSnapshot ?? {}
  const contractor =
    input.contractorSameAsInsured === false && input.contractorSnapshot
      ? input.contractorSnapshot
      : insured

  const key = String(fieldKey ?? '')
  const beneficiary = input.beneficiarySnapshot
  if (/beneficiary/i.test(key) && snapshotHasPerson(beneficiary)) {
    return beneficiary
  }
  if (/^(payment_account_holder|account_holder)/i.test(key)) {
    const holder = paymentAccountHolderPerson(input.paymentData)
    if (holder) {
      return holder
    }
  }

  if (mapping?.useSecondaryCustomer === true) {
    return contractor
  }

  if (/contractor|secondary|계약자/i.test(key)) {
    return contractor
  }
  if (/insured|policyholder|customer_|피보험/i.test(key)) {
    return insured
  }
  return insured
}

function formatGroupValue(group, fieldName, raw, fieldType) {
  if (!raw) {
    return ''
  }
  if (group === 'claim' && (fieldName === 'claim_type' || fieldName === 'claimType' || fieldName === 'type')) {
    if (fieldType === 'text' || fieldType === 'textarea') {
      return CLAIM_TYPE_LABELS[raw] ?? raw
    }
    return raw
  }
  if (group === 'payment' && (fieldName === 'account_type' || fieldName === 'accountType')) {
    if (fieldType === 'text' || fieldType === 'textarea') {
      return ACCOUNT_TYPE_LABELS[raw] ?? raw
    }
    return raw
  }
  return raw
}

function isPersonNameFieldKey(fieldKey, customerFieldKey) {
  if (String(customerFieldKey ?? '') === 'name') {
    return true
  }
  const key = String(fieldKey ?? '').toLowerCase()
  if (key === 'name') {
    return true
  }
  return /^(insured_|contractor_|customer_|policyholder_|secondary_)?name$/.test(key)
}

function isConsentSsnFieldKey(fieldKey, mapping) {
  const key = String(fieldKey ?? '')
  if (/_birth_gender$/i.test(key) || /_ssn$/i.test(key)) {
    return true
  }
  if (mapping?.dataSourceType === 'customer') {
    const ck = String(mapping.customerFieldKey ?? '')
    if (ck === 'ssn' || ck === 'residentRegistrationNumber') {
      return true
    }
  }
  return false
}

function formatConsentBirthGender(rawSsn) {
  const digits = String(rawSsn ?? '').replace(/\D/g, '')
  if (digits.length >= 7) {
    return `${digits.slice(0, 6)}-${digits.slice(6, 7)}`
  }
  return text(rawSsn)
}

function formatConsentFullSsn(rawSsn) {
  const raw = text(rawSsn)
  if (raw.includes('-')) {
    return raw
  }
  const digits = String(rawSsn ?? '').replace(/\D/g, '')
  if (digits.length === 13) {
    return `${digits.slice(0, 6)}-${digits.slice(6, 13)}`
  }
  return raw
}

function resolveConsentSsnValue(fieldKey, mapping, targetPerson) {
  const raw = valueByKey(targetPerson, 'ssn') || valueByKey(targetPerson, 'residentRegistrationNumber')
  const key = String(fieldKey ?? '')
  if (/_birth_gender$/i.test(key)) {
    return formatConsentBirthGender(raw)
  }
  return formatConsentFullSsn(raw)
}

function isConsentAllowedNonBlankTextField(fieldKey, mapping) {
  if (isPersonNameFieldKey(fieldKey, mapping?.customerFieldKey)) {
    return true
  }
  const key = String(fieldKey ?? '')
  if (/_signatory_name$/.test(key) || key === 'consent_p4_self_name') {
    return true
  }
  if (/_signatory_name_2$/.test(key) || /_beneficiary_name$/.test(key)) {
    return true
  }
  if (/_signatory_name_3$/.test(key)) {
    return true
  }
  if (/_insured_name$/.test(key)) {
    return true
  }
  if (/guardian_\d+_name$/.test(key) || /_guardian_name$/.test(key)) {
    return true
  }
  if (/_delegate_name$/.test(key)) {
    return true
  }
  if (/written_date/i.test(key)) {
    return true
  }
  if (isConsentSsnFieldKey(fieldKey, mapping)) {
    return true
  }
  return false
}

/**
 * 청구서(claim_form) 전용 — 매핑 후에도 비어 있을 때 snapshot/payment fallback.
 * @param {string} fieldKey
 * @param {string} resolved
 * @param {object} input
 * @param {object} mapping
 */
/**
 * @param {string} fieldKey
 * @param {object} input
 * @returns {string | null} null = 이 resolver 대상 아님
 */
function resolveGuardianPersonFieldValue(fieldKey, input) {
  const key = String(fieldKey ?? '')
  const guardianSnap = input.guardianSnapshot
  const guardian2Snap = input.guardian2Snapshot
  const primarySnap = (idx) => (idx === 2 ? guardian2Snap : guardianSnap)
  const matchIdx = key.match(/^guardian_(\d+)_(name|ssn|phone|relation)$/)
  if (matchIdx) {
    const idx = Number(matchIdx[1])
    const prop = matchIdx[2] === 'ssn' ? 'ssn' : matchIdx[2] === 'phone' ? 'phone' : matchIdx[2] === 'relation' ? 'relationToInsured' : 'name'
    if (idx === 1 && !guardianSnap) return ''
    return valueByKey(primarySnap(idx) ?? {}, prop)
  }
  if (/^guardian_(name|ssn|phone|relation)$/.test(key)) {
    if (!guardianSnap) return ''
    const prop = key.endsWith('_ssn') ? 'ssn' : key.endsWith('_phone') ? 'phone' : key.endsWith('_relation') ? 'relationToInsured' : 'name'
    return valueByKey(guardianSnap, prop)
  }
  const consentGuardian = key.match(/guardian_(\d+)_(name|ssn|phone|relation)$/)
  if (consentGuardian) {
    const idx = Number(consentGuardian[1])
    const tail = consentGuardian[2]
    if (idx === 1 && !guardianSnap) return ''
    const prop = tail === 'ssn' ? 'ssn' : tail === 'phone' ? 'phone' : tail === 'relation' ? 'relationToInsured' : 'name'
    return valueByKey(primarySnap(idx) ?? {}, prop)
  }
  if (/_guardian_\d+_(name|ssn|phone|relation)$/.test(key)) {
    const m = key.match(/_guardian_(\d+)_(name|ssn|phone|relation)$/)
    if (!m) return null
    const idx = Number(m[1])
    if (idx === 1 && !guardianSnap) return ''
    const tail = m[2]
    const prop = tail === 'ssn' ? 'ssn' : tail === 'phone' ? 'phone' : tail === 'relation' ? 'relationToInsured' : 'name'
    return valueByKey(primarySnap(idx) ?? {}, prop)
  }
  return null
}

function resolveClaimFormFieldFallback(fieldKey, resolved, input, mapping) {
  const key = String(fieldKey ?? '')
  let value = text(resolved)

  if (key === 'payment_account_holder_ssn') {
    const useFallback = mapping?.dataSourceType !== 'customer' || !value.trim()
    if (useFallback) {
      value =
        valueByKey(input.paymentData ?? {}, 'holderSsn') ||
        valueByKey(input.beneficiarySnapshot ?? {}, 'ssn') ||
        valueByKey(input.insuredSnapshot ?? {}, 'ssn')
    }
  }

  if (key === 'claim_applicant_ssn' && !value.trim()) {
    value =
      valueByKey(input.beneficiarySnapshot ?? {}, 'ssn') ||
      valueByKey(input.insuredSnapshot ?? {}, 'ssn')
  }

  if (key === 'claim_applicant_name' && !value.trim()) {
    value =
      valueByKey(input.beneficiarySnapshot ?? {}, 'name') ||
      valueByKey(input.insuredSnapshot ?? {}, 'name')
  }

  if (key === 'claim_guardian_name' && !value.trim()) {
    value = valueByKey(input.guardianSnapshot ?? input.claimData?.guardian ?? {}, 'name')
  }

  return value
}

function applyConsentFormTextBlanking(fieldKey, fieldType, mapping, resolvedValue) {
  if (fieldType === 'checkbox' || fieldType === 'signature') {
    return resolvedValue
  }
  if (isConsentAllowedNonBlankTextField(fieldKey, mapping)) {
    return resolvedValue
  }
  return ''
}

/**
 * 동의서 3페이지 «대리인(위임수익자) 성명» — 서명 역할(delegate)과 동일 출처.
 * @param {object} input
 */
/**
 * 롯데손보 등 단일 텍스트 칸( datePart 없음, segments 아님 ) 작성일 포맷.
 * @param {{ placements?: unknown[], textOutput?: { mode?: string } } | null | undefined} field
 */
function usesSlashWrittenDateFormat(field) {
  const placements = field?.placements
  if (!Array.isArray(placements) || placements.length === 0) {
    return false
  }
  if (placements.some((placement) => placement?.datePart != null)) {
    return false
  }
  const mode = field?.textOutput?.mode ?? 'text'
  return mode !== 'segments'
}

/**
 * @param {string} ymd ISO 달력일 YYYY-MM-DD
 * @param {{ placements?: unknown[], textOutput?: { mode?: string } } | null | undefined} field
 */
function formatAutoWrittenDateValue(ymd, field) {
  if (usesSlashWrittenDateFormat(field)) {
    return ymd.replace(/-/g, '/')
  }
  return ymd
}

/**
 * @param {string} explicitRaw
 * @param {{ placements?: unknown[], textOutput?: { mode?: string } } | null | undefined} field
 * @param {Date} [now]
 */
function resolveWrittenDateWithDefault(explicitRaw, field, now) {
  const explicit = text(explicitRaw)
  if (explicit.trim()) {
    return explicit
  }
  const ymd = seoulYmd(now ?? new Date())
  return formatAutoWrittenDateValue(ymd, field)
}

/**
 * @param {string} fieldKey
 * @param {object} claimData
 */
function readExplicitConsentWrittenDate(fieldKey, claimData) {
  const data = claimData && typeof claimData === 'object' ? claimData : {}
  return (
    valueByKey(data, fieldKey) ||
    valueByKey(data, 'consentP4WrittenDate') ||
    valueByKey(data, 'writtenDate')
  )
}

/**
 * @param {string} fieldKey
 * @param {object} input
 */
function readExplicitClaimWrittenDate(fieldKey, input) {
  const claimData = input.claimData ?? {}
  const specific =
    claimData.companySpecificFields && typeof claimData.companySpecificFields === 'object'
      ? claimData.companySpecificFields
      : {}
  const source = { ...claimData, ...specific }
  delete source.companySpecificFields
  const { group, field: fieldName } = resolveFieldGroup(fieldKey)
  if (group === 'claim') {
    return valueByKey(source, fieldName) || valueByKey(claimData, 'writtenDate')
  }
  return valueByKey(source, fieldKey) || valueByKey(claimData, 'writtenDate')
}

function resolveConsentSignatoryName3(input) {
  const caseCommon = input._caseCommon
  if (caseCommon != null && typeof caseCommon === 'object') {
    const claimantName = valueByKey(caseCommon.claimant ?? {}, 'name')
    if (text(claimantName)) {
      return claimantName
    }
    return valueByKey(input.claimantSnapshot ?? {}, 'name')
  }
  const delegatePerson = input.delegateSnapshot ?? input.claimData?.delegate ?? {}
  const fromDelegate = valueByKey(delegatePerson, 'name')
  if (text(fromDelegate)) {
    return fromDelegate
  }
  return valueByKey(input.claimantSnapshot ?? {}, 'name')
}

function resolveConsentFormFieldValues(fields, input, consentTarget, options = {}) {
  const insured = input.insuredSnapshot ?? {}
  const contractor =
    input.contractorSameAsInsured === false && input.contractorSnapshot
      ? input.contractorSnapshot
      : insured
  const targetPerson = consentTarget === 'contractor' ? contractor : insured
  /** @type {Record<string, string>} */
  const out = {}

  for (const field of fields) {
    const key = String(field.fieldKey ?? '')
    if (!key) {
      continue
    }
    const fieldType = String(field.fieldType ?? 'text')
    const mapping = field.dataMapping ?? {}

    if (fieldType === 'signature' || fieldType === 'checkbox') {
      continue
    }

    if (isPersonNameFieldKey(key, mapping?.customerFieldKey)) {
      out[key] = valueByKey(targetPerson, 'name')
      continue
    }

    if (mapping.dataSourceType === 'customer' && mapping.customerFieldKey === 'name') {
      out[key] = valueByKey(targetPerson, 'name')
      continue
    }

    if (/_signatory_name$/.test(key) || key === 'consent_p4_self_name') {
      out[key] = valueByKey(targetPerson, 'name')
      continue
    }

    if (/_signatory_name_2$/.test(key) || /_beneficiary_name$/.test(key)) {
      out[key] = valueByKey(input.beneficiarySnapshot ?? {}, 'name')
      continue
    }

    if (/_signatory_name_3$/.test(key)) {
      out[key] = resolveConsentSignatoryName3(input)
      continue
    }

    if (/_delegate_name$/.test(key)) {
      out[key] =
        valueByKey(input.delegateSnapshot ?? {}, 'name') ||
        valueByKey(input.claimData?.delegate ?? {}, 'name') ||
        valueByKey(input.guardianSnapshot ?? {}, 'name')
      continue
    }

    if (/_insured_name$/.test(key)) {
      out[key] = valueByKey(targetPerson, 'name')
      continue
    }

    if (isConsentSsnFieldKey(key, mapping)) {
      out[key] = resolveConsentSsnValue(key, mapping, targetPerson)
      continue
    }

    const guardianNameMatch = key.match(/guardian_(\d+)_name$/)
    if (guardianNameMatch) {
      const idx = Number(guardianNameMatch[1])
      const snap =
        idx === 2
          ? input.guardian2Snapshot ?? input.claimData?.guardian2 ?? null
          : input.guardianSnapshot ?? input.claimData?.guardian1 ?? input.claimData?.guardian ?? null
      out[key] = valueByKey(snap ?? {}, 'name')
      continue
    }
    if (/_guardian_name$/.test(key)) {
      out[key] = valueByKey(input.guardianSnapshot ?? input.claimData?.guardian ?? {}, 'name')
      continue
    }

    if (/written_date/i.test(key)) {
      const explicit = readExplicitConsentWrittenDate(key, input.claimData ?? {})
      out[key] = resolveWrittenDateWithDefault(explicit, field, options.now)
      continue
    }

    out[key] = ''
  }

  return out
}

/**
 * @param {Array<{ fieldKey?: string, fieldType?: string, dataMapping?: object }>} fields
 * @param {object} input
 * @param {{ documentType?: 'claim_form' | 'consent_form' | null, consentTarget?: 'insured' | 'contractor' | null, now?: Date }} [options]
 */
export function resolveInsuranceClaimFieldValues(fields, input, options = {}) {
  const documentType = options.documentType ?? null
  const consentTarget = options.consentTarget ?? null

  if (documentType === 'consent_form' && consentTarget) {
    return resolveConsentFormFieldValues(fields, input, consentTarget, options)
  }

  const insured = input.insuredSnapshot ?? {}
  const contractor =
    input.contractorSameAsInsured === false && input.contractorSnapshot
      ? input.contractorSnapshot
      : insured
  const claimType = resolvedClaimType(input.claimData ?? {})
  const formHasTrafficField = fields.some((f) => String(f?.fieldKey ?? '') === 'claim_type_traffic')
  const docHasGuardianSig = fields.some((f) =>
    ['guardian', 'guardian2', 'joint_custody'].includes(signatureRoleFromFieldSpec(f)),
  )
  const docHasBeneficiarySig = fields.some((f) => signatureRoleFromFieldSpec(f) === 'beneficiary')
  /** @type {Record<string, string>} */
  const out = {}

  for (const field of fields) {
    const key = String(field.fieldKey ?? '')
    if (!key) {
      continue
    }
    const fieldType = String(field.fieldType ?? 'text')
    const mapping = field.dataMapping ?? {}

    if (fieldType === 'signature') {
      continue
    }

    if (/written_date/i.test(key)) {
      const explicit = readExplicitClaimWrittenDate(key, input)
      out[key] = resolveWrittenDateWithDefault(explicit, field, options.now)
      continue
    }

    const guardianResolved = resolveGuardianPersonFieldValue(key, input)
    if (guardianResolved !== null) {
      out[key] = guardianResolved
      continue
    }

    if (documentType === 'claim_form' && key === 'claim_applicant_name') {
      const guardianName = valueByKey(input.guardianSnapshot ?? {}, 'name')
      const common = input._caseCommon
      const insuredSsn = common?.insured?.ssn ?? input.insuredSnapshot?.ssn
      const insuredBirth = common?.insured?.birthDate ?? input.insuredSnapshot?.birthDate
      if (
        !docHasGuardianSig &&
        !docHasBeneficiarySig &&
        isInsuredMinorAtKstToday(insuredSsn, insuredBirth, options.now) &&
        text(guardianName)
      ) {
        out[key] = guardianName
        continue
      }
    }

    if (key === 'claim_type' && fieldType === 'checkbox') {
      out[key] = resolveUnifiedClaimTypeCheckboxValue(claimType, field)
      continue
    }

    const claimTypeCheckbox = resolveClaimTypeCheckboxValue(key, claimType, field, formHasTrafficField)
    if (claimTypeCheckbox !== null) {
      out[key] = claimTypeCheckbox
      continue
    }

    const plannerSms = resolveNotifyPlannerSmsValue(key, field, input.claimData ?? {})
    if (plannerSms !== null) {
      out[key] = plannerSms
      continue
    }

    const notifyCheckbox = resolveNotifyTargetCheckboxValue(key, field, input.claimData ?? {}, fields)
    if (notifyCheckbox !== null) {
      out[key] = notifyCheckbox
      continue
    }

    const notifyContact = resolveNotifyTargetDerivedFieldValue(key, field, input, fields)
    if (notifyContact !== null) {
      out[key] = notifyContact
      continue
    }

    if (isIdentityFieldKey(key)) {
      const identityValue = resolveIdentityFieldValue(key, field, input)
      if (identityValue !== null) {
        out[key] = identityValue
        continue
      }
    }

    if (
      isAccountRelationFieldKey(key) &&
      !isNotifyCompensationRelationField(key, field, fields)
    ) {
      const relationValue = resolveAccountRelationFieldValue(key, field, input, fields)
      if (relationValue !== null) {
        out[key] = relationValue
        continue
      }
    }

    if (isNotifyChannelFieldKey(key)) {
      const notifyChannelValue = resolveNotifyChannelFieldValue(key, field, input)
      if (notifyChannelValue !== null) {
        out[key] = notifyChannelValue
        continue
      }
    }

    const autoDebitCheckbox = resolveAutoDebitCheckboxValue(key, field, input.paymentData ?? {})
    if (autoDebitCheckbox !== null) {
      out[key] = autoDebitCheckbox
      continue
    }

    if (shouldBlankAccidentFieldForDisease(key, input.claimData)) {
      out[key] = ''
      continue
    }

    if (shouldBlankForAttachmentInputMode(key, input.claimData)) {
      out[key] = ''
      continue
    }

    if (mapping.dataSourceType === 'customer' && mapping.customerFieldKey) {
      const person = pickPersonSnapshot(input, key, mapping)
      let resolved = valueByKey(person, mapping.customerFieldKey)
      const ck = String(mapping.customerFieldKey ?? '')
      if (!resolved && (ck === 'ssn' || ck === 'residentRegistrationNumber')) {
        resolved = valueByKey(person, 'ssn') || valueByKey(person, 'residentRegistrationNumber')
      }
      const afterCustomer =
        documentType === 'consent_form'
          ? applyConsentFormTextBlanking(key, fieldType, mapping, resolved)
          : resolveClaimFormFieldFallback(key, resolved, input, mapping)
      out[key] = afterCustomer
      continue
    }

    const { group, field: fieldName } = resolveFieldGroup(key)
    let source = insured
    if (group === 'contractor') {
      source = contractor
    } else if (group === 'claim') {
      const claimData = input.claimData ?? {}
      const specific =
        claimData.companySpecificFields && typeof claimData.companySpecificFields === 'object'
          ? claimData.companySpecificFields
          : {}
      source = { ...claimData, ...specific }
      delete source.companySpecificFields
    } else if (group === 'payment') {
      source = input.paymentData ?? {}
    } else if (group === 'signature') {
      source = input.signatureData ?? {}
    }

    const raw = valueByKey(source, fieldName)

    if (documentType === 'consent_form') {
      out[key] = applyConsentFormTextBlanking(key, fieldType, mapping, formatGroupValue(group, fieldName, raw, fieldType))
      continue
    }

    out[key] = resolveClaimFormFieldFallback(
      key,
      formatGroupValue(group, fieldName, raw, fieldType),
      input,
      mapping,
    )
  }

  if (documentType !== 'consent_form') {
    applyClaimFormTrafficAndAccidentDetailRules(out, fields, claimType)
    applyClaimFormOtherInsuranceOutputSuppression(out, fields)
    applyClaimFormMedicalAidOutputSuppression(out, fields)
    applyLinaDoc130AndDbDoc116OutputRules(out, fields)
  }

  return out
}
