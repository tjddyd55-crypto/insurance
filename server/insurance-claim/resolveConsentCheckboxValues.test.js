import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveConsentCheckboxValues } from './resolveConsentCheckboxValues.js'
import { applyConsentFormCheckboxValues } from './buildInsuranceClaimStampPayload.js'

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

test('선택형 동의: 값 없으면 미체크', () => {
  const out = resolveConsentCheckboxValues([choiceField], {}, { claimData: {} })
  assert.equal('consent_p1_agree_1' in out, false)
})

test('선택형 동의: agree만 체크', () => {
  const out = resolveConsentCheckboxValues(
    [choiceField],
    {},
    { claimData: { companySpecificFields: { consent_p1_agree_1: 'agree' } } },
  )
  assert.equal(out.consent_p1_agree_1, 'agree')
})

test('선택형 동의: disagree만 체크', () => {
  const out = resolveConsentCheckboxValues(
    [choiceField],
    {},
    { claimData: { companySpecificFields: { consent_p1_agree_1: 'disagree' } } },
  )
  assert.equal(out.consent_p1_agree_1, 'disagree')
})

test('선택형 동의: 레거시 필드는 이 함수가 건드리지 않음', () => {
  const out = resolveConsentCheckboxValues([legacyField], {}, { claimData: {} })
  assert.equal('legacy_agree_all' in out, false)
})

test('레거시 동의 필드는 applyConsentFormCheckboxValues가 전체 체크 유지', () => {
  const out = applyConsentFormCheckboxValues([legacyField], {})
  assert.equal(out.legacy_agree_all, '["yes","marketing"]')
})

test('선택형 필드는 레거시 전체 체크 대상이 아님', () => {
  const out = applyConsentFormCheckboxValues([choiceField], {})
  assert.equal('consent_p1_agree_1' in out, false)
})