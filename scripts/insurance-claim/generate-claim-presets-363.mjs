/**
 * Issue #363 — QA 분리 PDF·원본 지문 기반 프리셋 JSON 생성 (server/insurance-claim/presets).
 * 실행: node scripts/insurance-claim/generate-claim-presets-363.mjs
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDigitPlacementsFromAnchors } from '../../server/pdf-engine/qa/digitPlacementLayout.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const OUT_DIR = path.join(ROOT, 'server/insurance-claim/presets')
const SPLIT = '/workspace/t907-qa/pdf/split'
const ORIG = '/workspace/t907-qa/pdf/orig'
const LAYOUT_SCAN = '/workspace/t907-qa/pdf/363/layout-scan.json'

const ORIGINAL_SHA = {
  'hyundai-marine': '137e47b84a6244bb39c957501d49decdf8dfd655e5f26af873f8466509beee8b',
  'meritz-fire': '9cd9c4bf1a5009914c82a42183a0c4a7429ef82e02e5a1126c4a5ba429127ee5',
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

function chkPlacement(page, x, y, checkedValue = 'agree') {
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
    {
      fieldKey: 'claim_medical_aid_yes',
      label: '의료급여 수급권자 예',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 300, 584.7, 'yes')],
    },
    {
      fieldKey: 'claim_medical_aid_no',
      label: '의료급여 수급권자 아니오',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 339, 584.7, 'no')],
    },
    {
      fieldKey: 'claim_group_insurance_yes',
      label: '단체보험 예',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 480, 584.7, 'yes')],
    },
    {
      fieldKey: 'claim_group_insurance_no',
      label: '단체보험 아니오',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 520.3, 584.7, 'no')],
    },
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
    {
      fieldKey: 'claim_notify_target_insured',
      label: '안내 대상 피보험자',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 147.8, 511.4, 'insured')],
    },
    {
      fieldKey: 'claim_notify_target_contractor',
      label: '안내 대상 계약자',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 216.6, 511.4, 'contractor')],
    },
    {
      fieldKey: 'claim_notify_channel_sms',
      label: '문자 안내',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 147.6, 490.2, 'sms')],
    },
    {
      fieldKey: 'claim_notify_channel_phone',
      label: '전화 안내',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 189.7, 490.2, 'phone')],
    },
    {
      fieldKey: 'claim_notify_channel_mail',
      label: '우편 안내',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 231.8, 490.2, 'mail')],
    },
    {
      fieldKey: 'claim_notify_channel_email',
      label: '이메일 안내',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 274, 490.2, 'email')],
    },
    {
      fieldKey: 'claim_planner_sms_yes',
      label: '플래너 문자 안내 예',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 350.2, 471.7, 'yes')],
    },
    {
      fieldKey: 'claim_planner_sms_no',
      label: '플래너 문자 안내 아니오',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 499, 471.7, 'no')],
    },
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
    {
      fieldKey: 'claim_intake_new',
      label: '신규접수',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 401.3, 429.8, 'new')],
    },
    {
      fieldKey: 'claim_intake_additional',
      label: '추가접수',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 493.7, 429.8, 'additional')],
    },
    {
      fieldKey: 'claim_type_disease',
      label: '질병',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 101.4, 407.9, 'disease')],
    },
    {
      fieldKey: 'claim_type_injury',
      label: '상해',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 170.7, 407.9, 'injury')],
    },
    {
      fieldKey: 'claim_type_traffic',
      label: '교통사고',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 240, 407.9, 'traffic')],
    },
    {
      fieldKey: 'claim_treatment_inpatient',
      label: '입원',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 401.3, 407.9, 'inpatient')],
    },
    {
      fieldKey: 'claim_treatment_outpatient',
      label: '통원',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 457.3, 407.9, 'outpatient')],
    },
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
    {
      fieldKey: 'claim_auto_debit_yes',
      label: '자동이체 예',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 126.6, 222.5, 'yes')],
    },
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
      ...(() => {
        const digits = buildDigitPlacementsFromAnchors({
          page,
          firstX: 298.2,
          firstY: 222.5,
          lastX: 298.2 + 13 * 15.2,
          lastY: 222.5,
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
        dataMapping: { dataSourceType: 'manual' },
        placements: [chkPlacement(page, coords[0], coords[1], 'agree')],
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
      fieldKey: `consent_p${page + 1}_written_date`,
      label: `${page + 1}p 동의일`,
      fieldType: 'text',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [txtPlacement(page, 400, 120, 100)],
    })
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
      fieldKey: 'claim_type_disease',
      label: '질병',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 120, 500, 'disease')],
    },
    {
      fieldKey: 'claim_type_injury',
      label: '상해',
      fieldType: 'checkbox',
      required: false,
      orderIndex: next(),
      inputRole: 'customer',
      dataMapping: { dataSourceType: 'manual' },
      placements: [chkPlacement(page, 180, 500, 'injury')],
    },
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

const MERITZ_CONSENT_AGREE = {
  0: [[515, 400], [515, 300], [515, 200]],
  1: [[515, 380], [515, 280], [515, 180]],
  2: [[515, 360], [515, 260], [515, 160], [515, 120], [515, 80]],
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
        dataMapping: { dataSourceType: 'manual' },
        placements: [chkPlacement(page, coords[0], coords[1], 'agree')],
      })
    })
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

function pickSourcePdf(layout, companyKey, docType) {
  const doc = layout.documents.find((d) => d.companyKey === companyKey && d.documentType === docType)
  const orig = layout.originals[companyKey]
  if (!doc || !orig) throw new Error(`layout meta missing ${companyKey}/${docType}`)
  return {
    originalSha256: ORIGINAL_SHA[companyKey],
    matchOriginalSha256: false,
    originalPageCount: orig.pageCount,
    splitPageCount: doc.pageCount,
    pages: doc.pages.map((p) => ({
      index: p.pageIndex,
      widthPt: p.widthPt,
      heightPt: p.heightPt,
      rotation: 0,
      textContentHash: p.textContentHash,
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
      '메리츠 청구서 일부 좌표는 빈 양식 기준 추정 — 관리자 육안 보정 필요',
      '동의 체크는 claimData.companySpecificFields[consent_*] 값이 true/동의함일 때만 출력',
    ],
    sourcePdf: pickSourcePdf(layout, companyKey, documentType),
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
  const stats = {}
  stats.hyundaiClaim = await writePreset(
    'hyundai-marine.claim_form.v1',
    'hyundai-marine',
    'claim_form',
    buildHyundaiClaimForm(),
  )
  stats.hyundaiConsent = await writePreset(
    'hyundai-marine.consent_form.v1',
    'hyundai-marine',
    'consent_form',
    buildHyundaiConsentForm(),
  )
  stats.meritzClaim = await writePreset(
    'meritz-fire.claim_form.v1',
    'meritz-fire',
    'claim_form',
    buildMeritzClaimForm(),
  )
  stats.meritzConsent = await writePreset(
    'meritz-fire.consent_form.v1',
    'meritz-fire',
    'consent_form',
    buildMeritzConsentForm(),
  )
  const manifestPath = path.join(OUT_DIR, 'preset-stats-363.json')
  await writeFile(manifestPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), stats }, null, 2)}\n`)
  console.log('wrote', manifestPath)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})