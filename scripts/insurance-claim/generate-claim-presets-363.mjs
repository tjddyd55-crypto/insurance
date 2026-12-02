/**
 * Issue #363 — QA 분리 PDF·원본 지문 기반 프리셋 JSON 생성 (server/insurance-claim/presets).
 * 실행: node scripts/insurance-claim/generate-claim-presets-363.mjs
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { buildDigitPlacementsFromAnchors } from '../../server/pdf-engine/qa/digitPlacementLayout.js'
import { computeClaimPdfTextContentHashes } from '../../server/insurance-claim/claimPdfDocumentFingerprint.js'

const execFileAsync = promisify(execFile)
const PYTHON_COORD = '/workspace/t907-qa/pdf/venv-tools/bin/python'
const COORD_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'build-claim-pdf-coordinates-363.py')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const OUT_DIR = path.join(ROOT, 'server/insurance-claim/presets')
const SPLIT = '/workspace/t907-qa/pdf/split'

const SPLIT_PDF_BY_DOC = {
  'hyundai-marine.claim_form': path.join(SPLIT, 'hyundai_claim_form_p1.pdf'),
  'hyundai-marine.consent_form': path.join(SPLIT, 'hyundai_consent_p2-5.pdf'),
  'meritz-fire.claim_form': path.join(SPLIT, 'meritz_claim_form_p1.pdf'),
  'meritz-fire.consent_form': path.join(SPLIT, 'meritz_consent_p2-4.pdf'),
}
const ORIG = '/workspace/t907-qa/pdf/orig'
const LAYOUT_SCAN = '/workspace/t907-qa/pdf/363/layout-scan.json'

const ORIGINAL_SHA = {
  'hyundai-marine': '137e47b84a6244bb39c957501d49decdf8dfd655e5f26af873f8466509beee8b',
  'meritz-fire': '9cd9c4bf1a5009914c82a42183a0c4a7429ef82e02e5a1126c4a5ba429127ee5',
}

async function loadCoordinatePatches() {
  const { stdout } = await execFileAsync(PYTHON_COORD, [COORD_SCRIPT])
  return JSON.parse(stdout)
}

function inferFieldTypeFromPatch(fieldKey, patch, base) {
  if (base?.fieldType) return base.fieldType
  if (fieldKey.includes('signature')) return 'signature'
  if (fieldKey.includes('_agree_')) return 'checkbox'
  const pls = patch?.placements ?? []
  if (pls.some((p) => p.checkedValue != null && String(p.checkedValue).trim() !== '')) {
    return 'checkbox'
  }
  if (patch?.fieldTypeHint === 'textarea') return 'textarea'
  return 'text'
}

const DROP_MERITZ_CLAIM_KEYS = new Set([
  'claim_type_disease',
  'claim_type_injury',
  'claim_type_compensation',
  'claim_type_property',
  'claim_notify_channel_fax',
  'claim_notify_channel_email',
  'claim_notify_channel_phone',
  'claim_accident_surgery',
  'claim_accident_diagnosis',
  'claim_accident_death',
  'claim_accident_disability',
  'claim_accident_driver',
  'claim_accident_inpatient',
  'claim_accident_outpatient',
  'claim_auto_insurance_yes',
  'claim_auto_debit_yes',
])

const DROP_LEGACY_CHECKBOX_KEYS = new Set([
    'claim_medical_aid_yes',
    'claim_medical_aid_no',
    'claim_group_insurance_yes',
    'claim_group_insurance_no',
    'claim_notify_target_insured',
    'claim_notify_target_contractor',
    'claim_notify_channel_sms',
    'claim_notify_channel_phone',
    'claim_notify_channel_mail',
    'claim_notify_channel_email',
    'claim_planner_sms_yes',
    'claim_planner_sms_no',
    'claim_intake_new',
    'claim_intake_additional',
    'claim_type_disease',
    'claim_type_injury',
    'claim_type_traffic',
    'claim_treatment_inpatient',
    'claim_treatment_outpatient',
    'claim_auto_debit_yes',
    'claim_coverage_actual_medical',
    'claim_coverage_hospital_daily',
    'claim_coverage_diagnosis',
    'claim_coverage_surgery',
    'claim_coverage_disability',
    'claim_coverage_death',
    'claim_coverage_other',
    'claim_other_insurance_samsung_fire',
    'claim_other_insurance_other',
    'claim_motorcycle_yes',
    'claim_auto_insurance_yes',
    'claim_accident_ampm_am',
    'claim_accident_ampm_pm',
  ])

function stripLegacyCheckboxFields(fields) {
  return fields.filter((f) => !DROP_LEGACY_CHECKBOX_KEYS.has(String(f.fieldKey ?? '')))
}

function stripMeritzClaimFields(fields) {
  return fields.filter((f) => !DROP_MERITZ_CLAIM_KEYS.has(String(f.fieldKey ?? '')))
}

function stripExtraMeritzConsentAgrees(fields) {
  const allowed = new Set()
  for (let page = 0; page < 3; page += 1) {
    const count = page === 1 ? 5 : 3
    for (let i = 1; i <= count; i += 1) {
      allowed.add(`consent_p${page + 1}_agree_${i}`)
    }
  }
  return fields.filter((f) => {
    const key = String(f.fieldKey ?? '')
    if (!key.includes('_agree_')) return true
    return allowed.has(key)
  })
}

function applyCoordinatePatches(fields, patches) {
  if (!patches || typeof patches !== 'object') return stripLegacyCheckboxFields(fields)
  const byKey = new Map(fields.map((f) => [f.fieldKey, f]))
  for (const key of DROP_LEGACY_CHECKBOX_KEYS) {
    byKey.delete(key)
  }
  for (const [fieldKey, patch] of Object.entries(patches)) {
    if (fieldKey === 'p6OffsetReport' || !patch || typeof patch !== 'object') continue
    const base = byKey.get(fieldKey)
    const merged = {
      ...(base ?? {
        fieldKey,
        label: fieldKey,
        fieldType: 'text',
        required: false,
        orderIndex: byKey.size + 1,
        inputRole: 'customer',
        dataMapping: { dataSourceType: 'manual' },
        placements: [],
      }),
    }
    merged.fieldType = inferFieldTypeFromPatch(fieldKey, patch, base)
    if (patch.placements) merged.placements = patch.placements
    if (patch.textOutput) merged.textOutput = patch.textOutput
    if (patch.clearTextOutput) {
      delete merged.textOutput
    }
    if (patch.fieldTypeHint) {
      merged.fieldType = patch.fieldTypeHint
    }
    if (patch.dataMappingExtra) {
      merged.dataMapping = { ...(merged.dataMapping ?? {}), ...patch.dataMappingExtra }
    }
    if (fieldKey.includes('_agree_') && merged.fieldType === 'checkbox') {
      merged.dataMapping = { ...(merged.dataMapping ?? {}), dataSourceType: 'manual', consentChoice: true }
    }
    byKey.set(fieldKey, merged)
  }
  return stripLegacyCheckboxFields(
    [...byKey.values()].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
  )
}

function cust(key, label, useSecondary = false) {
  return {
    dataSourceType: 'customer',
    customerFieldKey: key,
    customerFieldLabel: label,
    fallbackText: null,
    transformType: null,
    ...(useSecondary ? { useSecondaryCustomer: true } : {}),
  }
}

function txtPlacement(page, x, y, width = 140, height = 14, fontSize = 11, align = 'left') {
  return { page, x, y, width, height, fontSize, align }
}

const CHECKED_VALUE_LABELS = {
  yes: '예',
  no: '아니오',
  agree: '동의함',
  disagree: '동의하지 않음',
  insured: '피보험자',
  contractor: '계약자',
  sms: '문자',
  phone: '전화',
  mail: '우편',
  email: '이메일',
  new: '신규',
  additional: '추가',
  disease: '질병',
  injury: '상해',
  traffic: '교통사고',
  inpatient: '입원',
  outpatient: '통원',
  am: '오전',
  pm: '오후',
  actual_medical: '실손의료비',
  hospital_daily: '입원일당',
  diagnosis: '진단비',
  surgery: '수술비',
  disability: '후유장해',
  death: '사망',
  other: '기타',
  samsung_fire: '삼성화재',
  meritz: '메리츠',
}

function chkPlacement(page, x, y, checkedValue = 'agree', optionLabel = null) {
  const label =
    optionLabel ??
  (typeof checkedValue === 'string' && CHECKED_VALUE_LABELS[checkedValue]
      ? CHECKED_VALUE_LABELS[checkedValue]
      : null)
  return {
    page,
    x,
    y,
    width: 12,
    height: 12,
    fontSize: 10,
    align: 'center',
    checkedValue,
    checkboxStyle: 'check',
    ...(label ? { optionLabel: label } : {}),
  }
}

function mergedCheckboxField(fieldKey, label, page, placements, orderIndex, options = {}) {
  return {
    fieldKey,
    label,
    fieldType: 'checkbox',
    required: false,
    orderIndex,
    inputRole: 'customer',
    dataMapping: { dataSourceType: 'manual', ...(options.dataMappingExtra ?? {}) },
    placements,
  }
}

function signPlacement(page, x, y, w = 80, h = 28) {
  return { page, x, y, width: w, height: h, fontSize: null, align: 'left' }
}

function ssn13Field(fieldKey, label, page, firstX, y, orderIndex, useSecondary = false) {
  const digits = buildDigitPlacementsFromAnchors({
    page,
    firstX,
    firstY: y,
    lastX: firstX + 12 * 15.2,
    lastY: y,
    fontSize: 11,
    digitCount: 13,
    gapAfterIndex: 5,
    extraGapPt: 8,
  })
  return {
    fieldKey,
    label,
    fieldType: 'text',
    required: false,
    orderIndex,
    inputRole: 'customer',
    dataMapping: cust('ssn', label, useSecondary),
    placements: digits,
    textOutput: { mode: 'digits', digitCount: 13, valueKind: 'digits_only', digitAlign: 'left' },
  }
}

function phoneField(fieldKey, label, page, firstX, y, orderIndex) {
  const segs = [
    { sliceStart: 0, sliceEnd: 3, x: firstX, y },
    { sliceStart: 3, sliceEnd: 7, x: firstX + 55, y },
    { sliceStart: 7, sliceEnd: 11, x: firstX + 110, y },
  ]
  return {
    fieldKey,
    label,
    fieldType: 'text',
    required: false,
    orderIndex,
    inputRole: 'customer',
    dataMapping: cust('phone', label),
    placements: segs.map((s) => ({
      ...txtPlacement(page, s.x, s.y, 48, 14, 11, 'center'),
      sliceStart: s.sliceStart,
      sliceEnd: s.sliceEnd,
    })),
    textOutput: { mode: 'segments', valueKind: 'digits_only', segments: [{ sliceStart: 0, sliceEnd: 3 }, { sliceStart: 3, sliceEnd: 7 }, { sliceStart: 7, sliceEnd: 11 }] },
  }
}

function buildHyundaiClaimForm() {
  const page = 0
  let oi = 0
  const next = () => {
    oi += 1
    return oi
  }
  return [
    {
      fieldKey: 'insured_name',
      label: '피보험자 성명',
      fieldType: 'text',
      required: true,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명'),
      placements: [txtPlacement(page, 151, 613.4, 120)],
    },
    ssn13Field('insured_ssn', '피보험자 주민번호', page, 261.4, 612.5, next()),
    {
      fieldKey: 'insured_job',
      label: '직장/직무',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('job', '직업'),
      placements: [txtPlacement(page, 132.6, 590.8, 160)],
    },
    mergedCheckboxField('claim_medical_aid', '의료급여 수급권자', page, [
      chkPlacement(page, 300, 584.7, 'yes'),
      chkPlacement(page, 339, 584.7, 'no'),
    ], next()),
    mergedCheckboxField('claim_group_insurance', '단체보험', page, [
      chkPlacement(page, 480, 584.7, 'yes'),
      chkPlacement(page, 520.3, 584.7, 'no'),
    ], next()),
    {
      fieldKey: 'contractor_name',
      label: '계약자 성명',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명', true),
      placements: [txtPlacement(page, 155.2, 556.9, 120)],
    },
    ssn13Field('contractor_ssn', '계약자 주민번호', page, 261.4, 556.8, next(), true),
    {
      fieldKey: 'claim_notify_name',
      label: '안내 대상자 성명',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명'),
      placements: [txtPlacement(page, 150, 534.3, 100)],
    },
    phoneField('claim_notify_phone', '안내 연락처', page, 214.3, 533.3, next()),
    mergedCheckboxField('claim_notify_target', '안내 대상', page, [
      chkPlacement(page, 147.8, 511.4, 'insured'),
      chkPlacement(page, 216.6, 511.4, 'contractor'),
      chkPlacement(page, 274.5, 511.4, 'other'),
    ], next()),
    mergedCheckboxField('claim_notify_channel', '안내 방법', page, [
      chkPlacement(page, 147.6, 490.2, 'sms'),
      chkPlacement(page, 189.7, 490.2, 'phone'),
      chkPlacement(page, 231.8, 490.2, 'mail'),
      chkPlacement(page, 274, 490.2, 'email'),
      chkPlacement(page, 333.6, 490.2, 'fax'),
    ], next()),
    mergedCheckboxField('claim_planner_sms', '플래너 문자 안내', page, [
      chkPlacement(page, 350.2, 471.7, 'yes'),
      chkPlacement(page, 499, 471.7, 'no'),
    ], next()),
    {
      fieldKey: 'claim_accident_datetime',
      label: '발병/사고 일시',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', claimDataKey: 'treatmentDate' },
      placements: [
        { ...txtPlacement(page, 102, 429.8, 24, 14, 11, 'center'), datePart: 'year' },
        { ...txtPlacement(page, 166.2, 429.8, 24, 14, 11, 'center'), datePart: 'month' },
        { ...txtPlacement(page, 218.5, 429.8, 24, 14, 11, 'center'), datePart: 'day' },
        { ...txtPlacement(page, 276.2, 429.8, 24, 14, 11, 'center'), datePart: 'hour' },
        { ...txtPlacement(page, 296, 429.8, 24, 14, 11, 'center'), datePart: 'minute' },
      ],
      textOutput: {
        mode: 'segments',
        valueKind: 'datetime',
        segments: [
          { datePart: 'year' },
          { datePart: 'month' },
          { datePart: 'day' },
          { datePart: 'hour' },
          { datePart: 'minute' },
        ],
      },
    },
    mergedCheckboxField('claim_intake', '접수 구분', page, [
      chkPlacement(page, 401.3, 429.8, 'new'),
      chkPlacement(page, 493.7, 429.8, 'additional'),
    ], next()),
    mergedCheckboxField('claim_type', '사고 유형', page, [
      chkPlacement(page, 101.4, 407.9, 'disease'),
      chkPlacement(page, 170.7, 407.9, 'injury'),
      chkPlacement(page, 240, 407.9, 'traffic'),
    ], next()),
    mergedCheckboxField('claim_treatment', '치료 형태', page, [
      chkPlacement(page, 401.3, 407.9, 'inpatient'),
      chkPlacement(page, 457.3, 407.9, 'outpatient'),
    ], next()),
    {
      fieldKey: 'claim_description',
      label: '치료경위/사고내용',
      fieldType: 'textarea',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', claimDataKey: 'claimDescription' },
      placements: [txtPlacement(page, 139, 389.2, 200, 40)],
    },
    {
      fieldKey: 'claim_hospital_name',
      label: '병원명',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 411.6, 385.3, 120)],
    },
    {
      fieldKey: 'claim_hospital_department',
      label: '진료과',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 492.6, 385.3, 80)],
    },
    mergedCheckboxField('claim_coverage', '청구 담보', page, [
      chkPlacement(page, 84.7, 330.6, 'actual_medical'),
      chkPlacement(page, 137.6, 330.6, 'hospital_daily'),
      chkPlacement(page, 182.4, 330.6, 'diagnosis'),
      chkPlacement(page, 219.1, 330.6, 'surgery'),
      chkPlacement(page, 257.5, 330.6, 'disability'),
      chkPlacement(page, 303.9, 330.6, 'death'),
      chkPlacement(page, 334.2, 330.6, 'other'),
    ], next()),
    mergedCheckboxField('claim_other_insurance', '타보험 가입', page, [
      chkPlacement(page, 84.8, 307.5, 'samsung_fire'),
      chkPlacement(page, 127.6, 307.5, 'samsung_life'),
      chkPlacement(page, 165.3, 307.5, 'hyundai_marine'),
      chkPlacement(page, 202.3, 307.5, 'hanwha'),
      chkPlacement(page, 237.5, 307.5, 'kb_insurance'),
      chkPlacement(page, 280.3, 307.5, 'meritz'),
      chkPlacement(page, 323.1, 307.5, 'heungkuk'),
      chkPlacement(page, 365.8, 307.5, 'other'),
    ], next()),
    mergedCheckboxField('claim_motorcycle', '이륜차', page, [
      chkPlacement(page, 494.8, 355.2, 'yes'),
      chkPlacement(page, 520.1, 355.2, 'no'),
    ], next()),
    mergedCheckboxField('claim_auto_insurance', '자동차보험 처리', page, [
      chkPlacement(page, 137.1, 330.6, 'yes'),
      chkPlacement(page, 192.2, 330.6, 'no'),
    ], next()),
    {
      fieldKey: 'claim_auto_insurer',
      label: '자동차보험 보험사',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 125, 330, 120)],
    },
    {
      fieldKey: 'claim_auto_manager',
      label: '자동차보험 담당자',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 260, 330, 100)],
    },
    {
      fieldKey: 'claim_auto_phone',
      label: '자동차보험 연락처',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 390, 330, 110)],
    },
    {
      fieldKey: 'claim_vehicle_number',
      label: '차량번호',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 125, 360, 90)],
    },
    mergedCheckboxField('claim_vehicle_seat', '탑승위치', page, [
      chkPlacement(page, 252.9, 360, 'driver'),
      chkPlacement(page, 291, 360, 'passenger'),
      chkPlacement(page, 329.2, 360, 'rear'),
      chkPlacement(page, 367.3, 360, 'walking'),
    ], next()),
    mergedCheckboxField('claim_auto_debit', '자동이체', page, [chkPlacement(page, 126.6, 235.3, 'yes')], next()),
    {
      fieldKey: 'payment_bank_name',
      label: '금융기관',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', claimDataKey: 'bankName' },
      placements: [txtPlacement(page, 126.6, 222.5, 60)],
    },
    {
      fieldKey: 'payment_account_number',
      label: '계좌번호',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', claimDataKey: 'accountNumber' },
      placements: [txtPlacement(page, 238, 222.5, 194)],
    },
    {
      fieldKey: 'payment_account_holder',
      label: '예금주',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', claimDataKey: 'accountHolder' },
      placements: [txtPlacement(page, 506.7, 222.5, 80)],
    },
    {
      fieldKey: 'claim_written_date',
      label: '작성일',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [
        { ...txtPlacement(page, 120.3, 136.4, 28, 14, 11, 'center'), datePart: 'year' },
        { ...txtPlacement(page, 167.2, 136.4, 28, 14, 11, 'center'), datePart: 'month' },
        { ...txtPlacement(page, 211, 136.4, 28, 14, 11, 'center'), datePart: 'day' },
      ],
      textOutput: {
        mode: 'segments',
        valueKind: 'date',
        segments: [{ datePart: 'year' }, { datePart: 'month' }, { datePart: 'day' }],
      },
    },
    {
      fieldKey: 'claim_applicant_name',
      label: '청구인 성명',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명'),
      placements: [txtPlacement(page, 414.7, 138, 80)],
    },
    {
      fieldKey: 'signature_insured',
      label: '피보험자 서명',
      fieldType: 'signature',
      required: true,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 460, 130, 90, 32)],
    },
    {
      fieldKey: 'signature_contractor',
      label: '계약자 서명',
      fieldType: 'signature',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', useSecondaryCustomer: true },
      placements: [signPlacement(page, 460, 105, 90, 32)],
    },
  ]
}

const HYUNDAI_CONSENT_AGREE = {
  0: [
    [516.2, 411.1],
    [516.0, 306.0],
    [515.8, 183.3],
  ],
  1: [
    [513.4, 281.6],
    [513.4, 182.4],
  ],
  2: [
    [511.7, 639.6],
    [513.1, 220.6],
    [511.4, 128.3],
  ],
  3: [
    [514.1, 559.1],
    [514.3, 512.9],
    [514.5, 423.7],
  ],
}

const CONSENT_GROUP_LABELS = ['수집이용', '국내제공', '국외제공', '조회']

function buildHyundaiConsentForm() {
  const fields = []
  let oi = 0
  const next = () => {
    oi += 1
    return oi
  }

  for (let page = 0; page < 4; page += 1) {
    const agrees = HYUNDAI_CONSENT_AGREE[page] ?? []
    agrees.forEach((coords, idx) => {
      const group = CONSENT_GROUP_LABELS[Math.floor(idx / 3)] ?? '동의'
      const sub = (idx % 3) + 1
      fields.push({
        fieldKey: `consent_p${page + 1}_agree_${idx + 1}`,
        label: `${page + 1}p ${group} ${sub} 동의함`,
        fieldType: 'checkbox',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: { dataSourceType: 'manual', consentChoice: true },
        placements: [
          chkPlacement(page, coords[0] - 98, coords[1], 'disagree'),
          chkPlacement(page, coords[0], coords[1], 'agree'),
        ],
      })
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_insured_name`,
      label: `${page + 1}p 피보험자 성명`,
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명'),
      placements: [txtPlacement(page, 157.7, 568.8, 120)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_insured_birth_gender`,
      label: `${page + 1}p 생년월일/성별/사업자번호`,
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('ssn', '생년월일'),
      placements: [txtPlacement(page, 286, 568.8, 120)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_claim_number`,
      label: `${page + 1}p 사고번호`,
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 466, 568.8, 90)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_written_date`,
      label: `${page + 1}p 동의일`,
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 400, 120, 100)],
    })
    if (page === 3) {
      fields.push({
        fieldKey: 'consent_p4_self_name',
        label: '4p 하단 본인 성명',
        fieldType: 'text',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: cust('name', '성명'),
        placements: [txtPlacement(page, 318, 120, 140)],
      })
      fields.push({
        fieldKey: 'consent_p4_guardian_name',
        label: '4p 하단 법정대리인 성명',
        fieldType: 'text',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: { dataSourceType: 'manual' },
        placements: [txtPlacement(page, 318, 95, 140)],
      })
    }
    fields.push({
      fieldKey: `consent_p${page + 1}_signature_insured`,
      label: `${page + 1}p 본인 서명`,
      fieldType: 'signature',
      required: true,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 430, 100, 90, 30)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_signature_guardian`,
      label: `${page + 1}p 법정대리인 서명`,
      fieldType: 'signature',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 430, 75, 90, 30)],
    })
  }
  return fields
}

function buildMeritzClaimForm() {
  const page = 0
  let oi = 0
  const next = () => {
    oi += 1
    return oi
  }
  return [
    {
      fieldKey: 'contractor_name',
      label: '계약자 성명',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명', true),
      placements: [txtPlacement(page, 120, 700, 100)],
    },
    ssn13Field('contractor_ssn', '계약자 주민번호', page, 200, 698, next(), true),
    {
      fieldKey: 'insured_name',
      label: '피보험자 성명',
      fieldType: 'text',
      required: true,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명'),
      placements: [txtPlacement(page, 120, 670, 100)],
    },
    ssn13Field('insured_ssn', '피보험자 주민번호', page, 200, 668, next()),
    {
      fieldKey: 'claim_policy_number',
      label: '증권번호',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 350, 670, 120)],
    },
    phoneField('claim_notify_phone', '보상 안내 연락처', page, 200, 620, next()),
    {
      fieldKey: 'payment_bank_name',
      label: '금융기관',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual', claimDataKey: 'bankName' },
      placements: [txtPlacement(page, 150, 280, 80)],
    },
    {
      ...(() => {
        const digits = buildDigitPlacementsFromAnchors({
          page,
          firstX: 280,
          firstY: 280,
          lastX: 280 + 13 * 15.2,
          lastY: 280,
          fontSize: 11,
          digitCount: 14,
        })
        return {
          fieldKey: 'payment_account_number',
          label: '계좌번호',
          fieldType: 'text',
          required: false,
          orderIndex: next(),
          inputRole: 'customer',
          dataMapping: { dataSourceType: 'manual', claimDataKey: 'accountNumber' },
          placements: digits,
          textOutput: { mode: 'digits', digitCount: 14, valueKind: 'digits_only', digitAlign: 'left' },
        }
      })(),
    },
    {
      fieldKey: 'claim_written_date',
      label: '작성일',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 120, 180, 120)],
    },
    {
      fieldKey: 'claim_applicant_name',
      label: '작성자 성명',
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: cust('name', '성명'),
      placements: [txtPlacement(page, 300, 180, 100)],
    },
    {
      fieldKey: 'signature_insured',
      label: '피보험자 서명',
      fieldType: 'signature',
      required: true,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 420, 170, 90, 32)],
    },
    {
      fieldKey: 'signature_guardian',
      label: '법정대리인 서명',
      fieldType: 'signature',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 420, 140, 90, 32)],
    },
  ]
}

function chk(page, x, y, checkedValue) {
  return chkPlacement(page, x, y, checkedValue)
}

function buildMeritzClaimFormExpanded() {
  const page = 0
  let oi = 100
  const next = () => {
    oi += 1
    return oi
  }
  const manual = { dataSourceType: 'manual' }
  const extra = [
    { fieldKey: 'claim_workplace_name', label: '직장명', fieldType: 'text', dataMapping: cust('job', '직업'), placements: [txtPlacement(page, 200, 676, 140)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_victim_name', label: '피해자 성명', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 200, 655, 120)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_victim_phone', label: '피해자 연락처', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 200, 628, 140)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_notify_name', label: '보상안내대상자 성명', fieldType: 'text', dataMapping: cust('name', '성명'), placements: [txtPlacement(page, 200, 622, 120)], orderIndex: next(), inputRole: 'customer', required: false },
    mergedCheckboxField('claim_medical_aid', '의료급여', page, [chk(page, 220, 676, 'yes'), chk(page, 290, 676, 'no')], next()),
    mergedCheckboxField('claim_accident_ampm', '오전/오후', page, [chk(page, 464.9, 400, 'am'), chk(page, 516.9, 400, 'pm')], next()),
    mergedCheckboxField('claim_notify_extra', '추가안내방법', page, [
      chk(page, 104, 600, 'email'),
      chk(page, 291, 600, 'fax'),
      chk(page, 428, 600, 'phone'),
    ], next()),
    { fieldKey: 'claim_notify_extra_email', label: '추가안내 E-mail', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 135, 600, 150)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_notify_extra_fax', label: '추가안내 FAX', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 332, 600, 90)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_notify_extra_phone', label: '추가안내 유선', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 470, 600, 110)], orderIndex: next(), inputRole: 'customer', required: false },
    mergedCheckboxField('claim_other_insurance_status', '타보험 해당', page, [
      chk(page, 338, 540, 'yes'),
      chk(page, 428, 540, 'no'),
    ], next()),
    mergedCheckboxField('claim_other_insurance', '타보험사', page, [
      chk(page, 64, 540, 'samsung_fire'),
      chk(page, 110, 540, 'hyundai_marine'),
      chk(page, 156, 540, 'db_insurance'),
      chk(page, 202, 540, 'kb_insurance'),
      chk(page, 241, 540, 'hanwha'),
      chk(page, 287, 540, 'heungkuk'),
      chk(page, 334, 540, 'lotte'),
      chk(page, 379, 540, 'nh'),
      chk(page, 424, 540, 'meritz'),
    ], next()),
    { fieldKey: 'claim_other_insurance_other', label: '타보험 기타', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 458, 540, 110)], orderIndex: next(), inputRole: 'customer', required: false },
    mergedCheckboxField('claim_type', '사고유형', page, [
      chk(page, 86, 470, 'disease'),
      chk(page, 221, 470, 'injury'),
      chk(page, 345, 470, 'compensation'),
      chk(page, 475, 470, 'property'),
    ], next()),
    mergedCheckboxField('claim_treatment_detail', '세부유형', page, [
      chk(page, 77, 430, 'inpatient'),
      chk(page, 126.2, 430, 'outpatient'),
      chk(page, 175.3, 430, 'surgery'),
      chk(page, 224.5, 430, 'diagnosis'),
      chk(page, 273.7, 430, 'death'),
      chk(page, 322.8, 430, 'disability'),
      chk(page, 372, 430, 'driver'),
    ], next()),
    { fieldKey: 'claim_accident_datetime', label: '사고일시', fieldType: 'text', dataMapping: { ...manual, claimDataKey: 'treatmentDate' }, placements: [txtPlacement(page, 120, 400, 200)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_description', label: '사고경위', fieldType: 'text', dataMapping: { ...manual, claimDataKey: 'claimDescription' }, placements: [txtPlacement(page, 120, 370, 300)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_accident_place', label: '사고장소', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 350, 300)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_diagnosis', label: '진단명', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 330, 200)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_hospital_name', label: '최초내원병원', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 310, 200)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_hospital_department', label: '진료과', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 330, 310, 120)], orderIndex: next(), inputRole: 'customer', required: false },
    mergedCheckboxField('claim_motorcycle', '이륜차', page, [chk(page, 114, 290, 'yes'), chk(page, 149, 290, 'no')], next()),
    mergedCheckboxField('claim_auto_insurance', '자동차보험 처리', page, [chk(page, 367, 290, 'yes'), chk(page, 408, 290, 'no')], next()),
    { fieldKey: 'claim_auto_insurer', label: '처리보험사', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 280, 290, 120)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_vehicle_number', label: '차량번호', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 270, 120)], orderIndex: next(), inputRole: 'customer', required: false },
    mergedCheckboxField('claim_vehicle_seat', '탑승위치', page, [
      chk(page, 363, 270, 'driver'),
      chk(page, 404, 270, 'passenger'),
      chk(page, 447, 270, 'rear'),
      chk(page, 492, 270, 'walking'),
      chk(page, 537, 270, 'other'),
    ], next()),
    { fieldKey: 'claim_intake_additional', label: '추가접수', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 250, 200)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_partial', label: '일부청구', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 360, 250, 200)], orderIndex: next(), inputRole: 'customer', required: false },
    mergedCheckboxField('claim_auto_debit', '자동이체 요청', page, [chk(page, 130, 230, 'yes')], next()),
    { fieldKey: 'payment_account_holder_ssn', label: '예금주 주민번호', fieldType: 'text', dataMapping: cust('ssn', '주민번호'), placements: [txtPlacement(page, 280, 200, 140)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'payment_account_relation', label: '피보험자와의 관계', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 200, 120)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'payment_account_holder', label: '예금주명', fieldType: 'text', dataMapping: { ...manual, claimDataKey: 'accountHolder' }, placements: [txtPlacement(page, 200, 220, 100)], orderIndex: next(), inputRole: 'customer', required: false },
    { fieldKey: 'claim_guardian_name', label: '법정대리인', fieldType: 'text', dataMapping: manual, placements: [txtPlacement(page, 120, 160, 120)], orderIndex: next(), inputRole: 'customer', required: false },
  ]
  const merged = new Map([...buildMeritzClaimForm(), ...extra].map((f) => [f.fieldKey, f]))
  return [...merged.values()]
}

/** placeholder coords — generate 시 manual SSOT 패치로 덮어씀 */
const MERITZ_CONSENT_AGREE = {
  0: [[515, 400], [515, 300], [515, 200]],
  1: [[515, 380], [515, 280], [515, 180], [515, 120], [515, 80]],
  2: [[515, 360], [515, 300], [515, 240]],
}

function buildMeritzConsentForm() {
  const fields = []
  let oi = 0
  const next = () => {
    oi += 1
    return oi
  }
  for (let page = 0; page < 3; page += 1) {
    const agrees = MERITZ_CONSENT_AGREE[page] ?? []
    agrees.forEach((coords, idx) => {
      fields.push({
        fieldKey: `consent_p${page + 1}_agree_${idx + 1}`,
        label: `${page + 1}p 동의함 ${idx + 1}`,
        fieldType: 'checkbox',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: { dataSourceType: 'manual', consentChoice: true },
        placements: [
          chkPlacement(page, coords[0] - 98, coords[1], 'disagree'),
          chkPlacement(page, coords[0], coords[1], 'agree'),
        ],
      })
    })
    if (page === 2) {
      fields.push({
        fieldKey: `consent_p${page + 1}_signatory_name`,
        label: `${page + 1}p 작성자 성명`,
        fieldType: 'text',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: cust('name', '성명'),
        placements: [txtPlacement(page, 442, 120, 60)],
      })
      fields.push({
        fieldKey: `consent_p${page + 1}_guardian_1_name`,
        label: `${page + 1}p 법정대리인1 성명`,
        fieldType: 'text',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: { dataSourceType: 'manual' },
        placements: [txtPlacement(page, 442, 95, 60)],
      })
      fields.push({
        fieldKey: `consent_p${page + 1}_guardian_2_name`,
        label: `${page + 1}p 법정대리인2 성명`,
        fieldType: 'text',
        required: false,
        orderIndex: next(),
        inputRole: 'customer',
        dataMapping: { dataSourceType: 'manual' },
        placements: [txtPlacement(page, 442, 70, 60)],
      })
    }
    fields.push({
      fieldKey: `consent_p${page + 1}_signature_insured`,
      label: `${page + 1}p 작성자 서명`,
      fieldType: 'signature',
      required: true,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 420, 120, 90, 30)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_signature_joint_custody`,
      label: `${page + 1}p 공동친권 동의 서명`,
      fieldType: 'signature',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 420, 95, 90, 30)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_signature_guardian_1`,
      label: `${page + 1}p 법정대리인1 서명`,
      fieldType: 'signature',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 300, 95, 90, 30)],
    })
    fields.push({
      fieldKey: `consent_p${page + 1}_signature_guardian_2`,
      label: `${page + 1}p 법정대리인2 서명`,
      fieldType: 'signature',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [signPlacement(page, 300, 70, 90, 30)],
    })
  }
  return fields
}

async function loadLayoutMeta() {
  const raw = await readFile(LAYOUT_SCAN, 'utf8')
  return JSON.parse(raw)
}

async function pickSourcePdf(layout, companyKey, docType) {
  const doc = layout.documents.find((d) => d.companyKey === companyKey && d.documentType === docType)
  const orig = layout.originals[companyKey]
  if (!doc || !orig) throw new Error(`layout meta missing ${companyKey}/${docType}`)
  const splitKey = `${companyKey}.${docType}`
  const splitPath = SPLIT_PDF_BY_DOC[splitKey]
  if (!splitPath) throw new Error(`split PDF map missing ${splitKey}`)
  const splitBuffer = await readFile(splitPath)
  const textHashes = await computeClaimPdfTextContentHashes(new Uint8Array(splitBuffer))
  return {
    originalSha256: ORIGINAL_SHA[companyKey],
    matchOriginalSha256: false,
    originalPageCount: orig.pageCount,
    splitPageCount: doc.pageCount,
    pages: doc.pages.map((p, i) => ({
      index: p.pageIndex,
      widthPt: p.widthPt,
      heightPt: p.heightPt,
      rotation: 0,
      textContentHash: textHashes[i] ?? '',
    })),
    splitFileSha256: doc.sha256,
    splitByteLength: doc.byteLength,
  }
}

async function writePreset(presetId, companyKey, documentType, fields) {
  const layout = await loadLayoutMeta()
  const preset = {
    presetId,
    companyKey,
    documentType,
    version: 1,
    status: 'dev_review',
    unresolvedNotes: [
      '메리츠 청구서: 점선·표 선 없는 영역 일부 좌표는 pdfplumber 추정 — 육안 보정 필요',
      'overlap QA(2025-12-02): diff 기준 잔여 겹침 ~37건(동의서 성명·주민 digit 근접) — v2 PNG 육안 추가 보정',
      '청구 UI 동의 agree/disagree 입력 없음 — companySpecificFields 수동·후속 UI 필요',
      '청구 작성 UI에 동의 선택(agree/disagree) 입력 없음 — 사용자 결정 필요 (fail-closed)',
      '선택형 동의 필드만 resolveConsentCheckboxValues 적용, 레거시 동의서는 전체 체크 유지',
    ],
    sourcePdf: await pickSourcePdf(layout, companyKey, documentType),
    fields,
  }
  const outPath = path.join(OUT_DIR, `${presetId}.json`)
  await writeFile(outPath, `${JSON.stringify(preset, null, 2)}\n`, 'utf8')
  const placementCount = fields.reduce((n, f) => n + (f.placements?.length ?? 0), 0)
  console.log(`${presetId}: fields=${fields.length} placements=${placementCount}`)
  return { fields: fields.length, placements: placementCount }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const coord = await loadCoordinatePatches()
  const stats = {}
  stats.hyundaiClaim = await writePreset(
    'hyundai-marine.claim_form.v1',
    'hyundai-marine',
    'claim_form',
    applyCoordinatePatches(buildHyundaiClaimForm(), coord['hyundai-marine.claim_form']),
  )
  stats.hyundaiConsent = await writePreset(
    'hyundai-marine.consent_form.v1',
    'hyundai-marine',
    'consent_form',
    applyCoordinatePatches(buildHyundaiConsentForm(), coord['hyundai-marine.consent_form']),
  )
  stats.meritzClaim = await writePreset(
    'meritz-fire.claim_form.v1',
    'meritz-fire',
    'claim_form',
    applyCoordinatePatches(
      stripMeritzClaimFields(buildMeritzClaimFormExpanded()),
      coord['meritz-fire.claim_form'],
    ),
  )
  stats.meritzConsent = await writePreset(
    'meritz-fire.consent_form.v1',
    'meritz-fire',
    'consent_form',
    stripExtraMeritzConsentAgrees(
      applyCoordinatePatches(buildMeritzConsentForm(), coord['meritz-fire.consent_form']),
    ),
  )
  const manifestPath = path.join(OUT_DIR, 'preset-stats-363.json')
  await writeFile(manifestPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), stats }, null, 2)}\n`)
  console.log('wrote', manifestPath)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})