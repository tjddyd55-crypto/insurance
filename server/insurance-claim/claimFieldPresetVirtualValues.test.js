import test from 'node:test'
import assert from 'node:assert/strict'
import { buildVirtualClaimRequestForPresetTest } from './claimFieldPresetVirtualRequest.js'
import { virtualValueForPresetField } from './claimFieldPresetVirtualValues.js'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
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