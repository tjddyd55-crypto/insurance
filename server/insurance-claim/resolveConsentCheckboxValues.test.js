import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isDisagreeConsentPlacement,
  resolveConsentCheckboxValues,
} from './resolveConsentCheckboxValues.js'
import { applyConsentFormCheckboxValues } from './buildInsuranceClaimStampPayload.js'
import { isCheckboxPlacementChecked, placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'

const choiceField = {
  fieldKey: 'consent_p1_agree_1',
  fieldType: 'checkbox',
  dataMapping: { consentChoice: true },
  placements: [{ checkedValue: 'disagree' }, { checkedValue: 'agree' }],
}

const legacyField = {
  fieldKey: 'legacy_agree_all',
  fieldType: 'checkbox',
  placements: [{ checkedValue: 'yes' }, { checkedValue: 'marketing' }],
}

const legacyWithDisagreePlacement = {
  fieldKey: 'legacy_items',
  fieldType: 'checkbox',
  placements: [{ checkedValue: 'a' }, { checkedValue: 'b' }, { checkedValue: 'disagree' }],
}

test('선택형 동의: 값 없어도 agree만 체크', () => {
  const out = resolveConsentCheckboxValues([choiceField], {}, { claimData: {} })
  assert.equal(out.consent_p1_agree_1, 'agree')
})

test('선택형 동의: claimData가 disagree여도 agree만 체크', () => {
  const out = resolveConsentCheckboxValues(
    [choiceField],
    {},
    { claimData: { companySpecificFields: { consent_p1_agree_1: 'disagree' } } },
  )
  assert.equal(out.consent_p1_agree_1, 'agree')
})

test('선택형 동의: agree 값이어도 agree 체크', () => {
  const out = resolveConsentCheckboxValues(
    [choiceField],
    {},
    { claimData: { companySpecificFields: { consent_p1_agree_1: 'agree' } } },
  )
  assert.equal(out.consent_p1_agree_1, 'agree')
})

test('선택형 동의: 레거시 필드는 이 함수가 건드리지 않음', () => {
  const out = resolveConsentCheckboxValues([legacyField], {}, { claimData: {} })
  assert.equal('legacy_agree_all' in out, false)
})

test('레거시 동의 필드는 applyConsentFormCheckboxValues가 전체 체크 유지', () => {
  const out = applyConsentFormCheckboxValues([legacyField], {})
  assert.equal(out.legacy_agree_all, '["yes","marketing"]')
})

test('레거시: disagree placement는 체크 대상에서 제외', () => {
  const out = applyConsentFormCheckboxValues([legacyWithDisagreePlacement], {})
  assert.equal(out.legacy_items, '["a","b"]')
  const raw = out.legacy_items
  const disagreeChecked = legacyWithDisagreePlacement.placements
    .filter((p) => placementCheckedValue(p) === 'disagree')
    .some((p) => isCheckboxPlacementChecked(raw, p))
  assert.equal(disagreeChecked, false)
})

test('선택형 필드는 레거시 전체 체크 대상이 아님', () => {
  const out = applyConsentFormCheckboxValues([choiceField], {})
  assert.equal('consent_p1_agree_1' in out, false)
})

test('isDisagreeConsentPlacement: disagree checkedValue 인식', () => {
  assert.equal(isDisagreeConsentPlacement(choiceField, { checkedValue: 'disagree' }), true)
  assert.equal(isDisagreeConsentPlacement(choiceField, { checkedValue: 'agree' }), false)
})