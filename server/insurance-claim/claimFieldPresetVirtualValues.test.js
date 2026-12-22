import test from 'node:test'
import assert from 'node:assert/strict'
import { buildVirtualClaimRequestForPresetTest } from './claimFieldPresetVirtualRequest.js'
import { virtualValueForPresetField } from './claimFieldPresetVirtualValues.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import {
  shouldSuppressMedicalAidOnClaimForm,
  shouldSuppressOtherInsuranceOnClaimForm,
} from './claimFieldValueResolver.js'
import {
  isCheckboxPlacementChecked,
  placementCheckedValue,
} from '../pdf-engine/renderer/checkboxStampLogic.js'

test('가상값 — 보조 claim_type_other·property는 자동 체크하지 않음', () => {
  const formFieldKeys = new Set([
    'claim_type_disease',
    'claim_type_injury',
    'claim_type_other',
    'claim_type_property',
  ])
  const other = {
    fieldKey: 'claim_type_other',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'agree' }],
  }
  const property = {
    fieldKey: 'claim_type_property',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'agree' }],
  }
  assert.equal(virtualValueForPresetField(other, { formFieldKeys }), '')
  assert.equal(virtualValueForPresetField(property, { formFieldKeys }), '')
})

test('가상값 — _yes/_no 분리 필드는 yes만 체크', () => {
  const yesField = {
    fieldKey: 'claim_medical_aid_yes',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'yes' }],
  }
  const noField = {
    fieldKey: 'claim_medical_aid_no',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'no' }],
  }
  const formFieldKeys = new Set(['claim_medical_aid_yes', 'claim_medical_aid_no'])

  assert.equal(
    virtualValueForPresetField(yesField, { formFieldKeys }),
    'yes',
  )
  assert.equal(virtualValueForPresetField(noField, { formFieldKeys }), '')
})

test('가상값 — 흥국생명 청구서 배타 체크박스 단일 선택', async () => {
  const preset = await loadClaimFieldPresetById('heungkuk-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')

  const yesNoPairs = [
    ['claim_medical_aid_yes', 'claim_medical_aid_no'],
    ['claim_other_insurance_yes', 'claim_other_insurance_no'],
  ]

  for (const [yesKey, noKey] of yesNoPairs) {
    const yesField = fields.find((f) => f.fieldKey === yesKey)
    const noField = fields.find((f) => f.fieldKey === noKey)
    if (!yesField || !noField) continue
    if (shouldSuppressOtherInsuranceOnClaimForm(yesKey, yesField, fields)) continue
    if (shouldSuppressMedicalAidOnClaimForm(yesKey, yesField, fields)) continue

    const yesChecked = yesField.placements.filter((p) =>
      isCheckboxPlacementChecked(payload.values[yesKey], p),
    )
    const noChecked = noField.placements.filter((p) =>
      isCheckboxPlacementChecked(payload.values[noKey], p),
    )
    assert.equal(yesChecked.length, 1, `${yesKey} must be checked`)
    assert.equal(noChecked.length, 0, `${noKey} must not be checked`)
  }

  const relationKeys = fields
    .map((f) => f.fieldKey)
    .filter((k) => /^account_relation_/.test(String(k)))
  if (relationKeys.length > 1) {
    let checkedCount = 0
    for (const key of relationKeys) {
      const field = fields.find((f) => f.fieldKey === key)
      const checked = (field?.placements ?? []).filter((p) =>
        isCheckboxPlacementChecked(payload.values[key], p),
      )
      checkedCount += checked.length
    }
    assert.equal(checkedCount, 1, 'account_relation_* must check exactly one')
    const selfField = fields.find((f) => f.fieldKey === 'account_relation_self')
    if (selfField) {
      const selfChecked = selfField.placements.filter((p) =>
        isCheckboxPlacementChecked(payload.values.account_relation_self, p),
      )
      assert.equal(selfChecked.length, 1)
      assert.equal(placementCheckedValue(selfChecked[0]), 'yes')
    }
  }
})

test('가상값 — KB라이프 청구서 자택·직장 주소 배타 (자택만 체크)', async () => {
  const preset = await loadClaimFieldPresetById('kb-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')

  const homeField = fields.find((f) => f.fieldKey === 'claim_address_home')
  const workField = fields.find((f) => f.fieldKey === 'claim_address_work')
  assert.ok(homeField)
  assert.ok(workField)

  const homeChecked = homeField.placements.filter((p) =>
    isCheckboxPlacementChecked(payload.values.claim_address_home, p),
  )
  const workChecked = workField.placements.filter((p) =>
    isCheckboxPlacementChecked(payload.values.claim_address_work, p),
  )
  assert.equal(homeChecked.length, 1, 'claim_address_home must be checked')
  assert.equal(workChecked.length, 0, 'claim_address_work must not be checked')
})

test('가상값 — 자동차보험 텍스트·체크 칸은 QA에서 비움', () => {
  const fields = [
    { fieldKey: 'claim_auto_insurer', fieldType: 'text', label: '자동차보험 보험사' },
    { fieldKey: 'claim_auto_manager', fieldType: 'text', label: '자동차보험 담당자' },
    { fieldKey: 'claim_auto_phone', fieldType: 'text', label: '자동차보험 연락처' },
    { fieldKey: 'claim_vehicle_number', fieldType: 'text' },
  ]
  assert.equal(
    virtualValueForPresetField(fields[0], { fields }),
    '',
  )
  assert.equal(virtualValueForPresetField(fields[1], { fields }), '')
  assert.equal(virtualValueForPresetField(fields[2], { fields }), '')
  assert.equal(virtualValueForPresetField(fields[3], { fields }), '12가3456')
})

test('가상값 — 경찰·산재·자동차보험 yes/no·이륜차보험은 QA에서 미체크', () => {
  const formFieldKeys = new Set([
    'claim_police_report_yes',
    'claim_police_report_no',
    'claim_industrial_accident_yes',
    'claim_industrial_accident_no',
    'claim_auto_insurance_yes',
    'claim_auto_insurance_no',
    'claim_motorcycle_insurance',
  ])
  for (const fieldKey of formFieldKeys) {
    const field = {
      fieldKey,
      fieldType: 'checkbox',
      placements: [{ checkedValue: fieldKey.endsWith('_no') ? 'no' : 'yes' }],
    }
    assert.equal(virtualValueForPresetField(field, { formFieldKeys }), '')
  }
})

test('가상값 — 실제 청구 데이터 medicalAid yes는 가상 억제와 무관', async () => {
  const preset = await loadClaimFieldPresetById('hana-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')

  const policeYes = fields.find((f) => f.fieldKey === 'claim_police_report_yes')
  if (policeYes) {
    const checked = policeYes.placements.filter((p) =>
      isCheckboxPlacementChecked(payload.values.claim_police_report_yes, p),
    )
    assert.equal(checked.length, 0)
  }

  const withUserData = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  withUserData.claimData = {
    ...withUserData.claimData,
    policeReportYes: 'yes',
    industrialAccidentYes: 'yes',
  }
  const userPayload = await buildInsuranceClaimStampPayload(fields, withUserData, 'claim_form')
  if (policeYes) {
    const checked = policeYes.placements.filter((p) =>
      isCheckboxPlacementChecked(userPayload.values.claim_police_report_yes, p),
    )
    assert.equal(checked.length, 1)
  }
})

test('가상값 — 신한라이프 본인 관계·account_relation_self 없으면 관계 칸 미체크', async () => {
  const preset = await loadClaimFieldPresetById('shinhan-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  if (!fields.some((f) => f.fieldKey === 'account_relation_spouse')) {
    return
  }
  assert.equal(fields.some((f) => f.fieldKey === 'account_relation_self'), false)

  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')

  const relationKeys = fields
    .map((f) => f.fieldKey)
    .filter((k) => /^account_relation_/.test(String(k)))
  let checkedCount = 0
  for (const key of relationKeys) {
    const field = fields.find((f) => f.fieldKey === key)
    checkedCount += (field?.placements ?? []).filter((p) =>
      isCheckboxPlacementChecked(payload.values[key], p),
    ).length
  }
  assert.equal(checkedCount, 0)
})

test('가상값 — KB doc120 claim_motorcycle_insurance 미체크', async () => {
  const preset = await loadClaimFieldPresetById('kb-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const field = fields.find((f) => f.fieldKey === 'claim_motorcycle_insurance')
  if (!field) return

  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')
  const checked = field.placements.filter((p) =>
    isCheckboxPlacementChecked(payload.values.claim_motorcycle_insurance, p),
  )
  assert.equal(checked.length, 0)
})

test('가상값 — 기본 fallback 가상값 미사용·조건부 칸 공란·성명·좌석 기타', () => {
  const emptyCases = [
    { fieldKey: 'claim_workplace_name', label: '직장명', fieldType: 'text' },
    { fieldKey: 'claim_beneficiary_name_english', label: '영문이름', fieldType: 'text' },
    { fieldKey: 'claim_beneficiary_nationality', label: '외국인 국적', fieldType: 'text' },
    { fieldKey: 'claim_driver_license_number', label: '운전면허번호', fieldType: 'text' },
    { fieldKey: 'claim_diagnosis_code', label: '질병 분류코드', fieldType: 'text' },
    { fieldKey: 'claim_coverage_other', label: '청구담보 기타', fieldType: 'text' },
    { fieldKey: 'claim_coverage_exclusion', label: '특정담보 보상제외 요청', fieldType: 'text' },
    { fieldKey: 'claim_delegator_name', label: '위임인 성명', fieldType: 'text' },
    { fieldKey: 'claim_vehicle_seat_other', fieldType: 'text' },
  ]
  for (const field of emptyCases) {
    assert.equal(
      virtualValueForPresetField(field, {}),
      '',
      `${field.fieldKey} must be empty in QA virtual preview`,
    )
  }

  assert.equal(
    virtualValueForPresetField(
      { fieldKey: 'claim_notify_name', label: '수익자/청구인 성명', fieldType: 'text' },
      {},
    ),
    '가상홍길동',
  )
  assert.equal(
    virtualValueForPresetField(
      {
        fieldKey: 'claim_manual_job',
        label: '직업 및 업종',
        fieldType: 'text',
        dataMapping: { dataSourceType: 'manual' },
      },
      {},
    ),
    '가상직장·가상직무',
  )
  assert.equal(
    virtualValueForPresetField(
      { fieldKey: 'custom_manual_field', label: '기타 입력', fieldType: 'text' },
      {},
    ),
    '',
    'unmapped manual text must not fall back to 가상값',
  )
})

test('가상값 — AIA 청구서 manual 텍스트에 가상값 문자열 없음', async () => {
  const preset = await loadClaimFieldPresetById('aia-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const formFieldKeys = new Set(fields.map((f) => String(f.fieldKey ?? '')))
  for (const field of fields) {
    if (field.fieldType !== 'text' || field.dataMapping?.dataSourceType === 'customer') continue
    const value = virtualValueForPresetField(field, { formFieldKeys, fields })
    assert.notEqual(value, '가상값', `${field.fieldKey} must not use generic fallback`)
  }
})

test('가상값 — 신규 청구 QA에서 추가접수·일부청구 텍스트 칸은 공란', () => {
  const additionalIntakeFields = [
    { fieldKey: 'claim_intake_additional', label: '추가접수', fieldType: 'text' },
    { fieldKey: 'claim_intake_additional_no', fieldType: 'text' },
    {
      fieldKey: 'claim_case_no',
      label: '사고번호 추가접수',
      fieldType: 'text',
    },
  ]
  for (const field of additionalIntakeFields) {
    assert.equal(
      virtualValueForPresetField(field, {}),
      '',
      `${field.fieldKey} must be empty for new-claim QA virtual preview`,
    )
  }

  const partialClaimFields = [
    { fieldKey: 'claim_partial', label: '일부청구', fieldType: 'text' },
    { fieldKey: 'claim_partial_amount', fieldType: 'text' },
  ]
  for (const field of partialClaimFields) {
    assert.equal(
      virtualValueForPresetField(field, {}),
      '',
      `${field.fieldKey} must be empty for partial-claim QA virtual preview`,
    )
  }
})

test('라이나 doc130 — 통원·실손만 체크(입원 동시 체크 없음)', async () => {
  const preset = await loadClaimFieldPresetById('lina-life.claim_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const request = buildVirtualClaimRequestForPresetTest({ consentAgree: 'all' }, fields)
  const payload = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')

  const inpatient = fields.find((f) => f.fieldKey === 'claim_accident_inpatient')
  const outpatient = fields.find((f) => f.fieldKey === 'claim_accident_outpatient')
  const actual = fields.find((f) => f.fieldKey === 'claim_coverage_actual_medical')

  if (inpatient && outpatient && actual) {
    assert.equal(
      inpatient.placements.filter((p) =>
        isCheckboxPlacementChecked(payload.values.claim_accident_inpatient, p),
      ).length,
      0,
    )
    assert.equal(
      outpatient.placements.filter((p) =>
        isCheckboxPlacementChecked(payload.values.claim_accident_outpatient, p),
      ).length,
      1,
    )
    assert.equal(
      actual.placements.filter((p) =>
        isCheckboxPlacementChecked(payload.values.claim_coverage_actual_medical, p),
      ).length,
      1,
    )
  }
})