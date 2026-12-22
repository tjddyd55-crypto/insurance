/**
 * 보험청구 전용 좌표 필드 값 해석기.
 * 일반 PDF 엔진의 customer mapping 스키마는 변경하지 않고, 청구 생성 경로에서만 호출한다.
 */
import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'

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

const NOTIFY_OTHER_CONTACT_FIELD_KEYS = new Set(['claim_notify_name', 'claim_notify_extra_phone', 'claim_notify_phone'])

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

/**
 * @param {string} fieldKey
 * @param {object} claimData
 * @returns {string | null}
 */
function resolveNotifyOtherContactFieldValue(fieldKey, claimData, field) {
  const key = String(fieldKey ?? '')
  if (!NOTIFY_OTHER_CONTACT_FIELD_KEYS.has(key)) {
    return null
  }
  const notifyTarget = resolvedNotifyTarget(claimData)
  if (notifyPdfTarget(notifyTarget) !== 'other') {
    // 피보험자·계약자·설계사: 프리셋에 매핑(고객 정보 등)이 있으면 기존 매핑을 그대로 쓰고,
    // 매핑이 없으면 별도 지정용으로 입력해 둔 값이 새지 않도록 공란으로 둔다.
    return field?.dataMapping?.dataSourceType ? null : ''
  }
  const data = claimData && typeof claimData === 'object' ? claimData : {}
  if (key === 'claim_notify_name') {
    return text(
      valueByKey(data, 'notifyName') ||
        valueByKey(data, 'notify_name') ||
        valueByKey(data, 'claim_notify_name'),
    )
  }
  if (key === 'claim_notify_extra_phone' || key === 'claim_notify_phone') {
    return text(
      valueByKey(data, 'notifyPhone') ||
        valueByKey(data, 'notify_phone') ||
        valueByKey(data, 'notify_extra_phone') ||
        valueByKey(data, key) ||
        valueByKey(data, 'claim_notify_extra_phone'),
    )
  }
  return ''
}

function resolveNotifyTargetCheckboxValue(fieldKey, field, claimData) {
  const key = String(fieldKey ?? '')
  if (!NOTIFY_TARGET_CHECKBOX_KEYS.has(key)) {
    return null
  }
  const notifyTarget = resolvedNotifyTarget(claimData)
  if (!notifyTarget) {
    return null
  }

  const pdfTarget = notifyPdfTarget(notifyTarget)

  if (key === 'claim_notify_target') {
    const placements = Array.isArray(field.placements) ? field.placements : []
    for (const placement of placements) {
      const checked = placementCheckedValue(placement)
      if (checked && checked === pdfTarget) {
        return checked
      }
    }
    return pdfTarget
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

function resolveConsentFormFieldValues(fields, input, consentTarget) {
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
      const delegatePerson =
        input.delegateSnapshot ?? input.claimData?.delegate ?? input.guardianSnapshot ?? {}
      out[key] = valueByKey(delegatePerson, 'name')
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
      const claimData = input.claimData ?? {}
      const fromClaim =
        valueByKey(claimData, key) ||
        valueByKey(claimData, snakeToCamel(key)) ||
        valueByKey(claimData, 'consentP4WrittenDate') ||
        valueByKey(claimData, 'writtenDate')
      out[key] = fromClaim
      continue
    }

    out[key] = ''
  }

  return out
}

/**
 * @param {Array<{ fieldKey?: string, fieldType?: string, dataMapping?: object }>} fields
 * @param {object} input
 * @param {{ documentType?: 'claim_form' | 'consent_form' | null, consentTarget?: 'insured' | 'contractor' | null }} [options]
 */
export function resolveInsuranceClaimFieldValues(fields, input, options = {}) {
  const documentType = options.documentType ?? null
  const consentTarget = options.consentTarget ?? null

  if (documentType === 'consent_form' && consentTarget) {
    return resolveConsentFormFieldValues(fields, input, consentTarget)
  }

  const insured = input.insuredSnapshot ?? {}
  const contractor =
    input.contractorSameAsInsured === false && input.contractorSnapshot
      ? input.contractorSnapshot
      : insured
  const claimType = resolvedClaimType(input.claimData ?? {})
  const formHasTrafficField = fields.some((f) => String(f?.fieldKey ?? '') === 'claim_type_traffic')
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

    if (key === 'claim_type' && fieldType === 'checkbox') {
      out[key] = resolveUnifiedClaimTypeCheckboxValue(claimType, field)
      continue
    }

    const claimTypeCheckbox = resolveClaimTypeCheckboxValue(key, claimType, field, formHasTrafficField)
    if (claimTypeCheckbox !== null) {
      out[key] = claimTypeCheckbox
      continue
    }

    const notifyCheckbox = resolveNotifyTargetCheckboxValue(key, field, input.claimData ?? {})
    if (notifyCheckbox !== null) {
      out[key] = notifyCheckbox
      continue
    }

    const notifyContact = resolveNotifyOtherContactFieldValue(key, input.claimData ?? {}, field)
    if (notifyContact !== null) {
      out[key] = notifyContact
      continue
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
    applyLinaDoc130AndDbDoc116OutputRules(out, fields)
  }

  return out
}
