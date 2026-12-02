import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveConsentCheckboxValues } from './resolveConsentCheckboxValues.js'

const sampleFields = [
  {
    fieldKey: 'consent_p1_agree_1',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'agree' }],
  },
  {
    fieldKey: 'consent_p1_agree_2',
    fieldType: 'checkbox',
    placements: [{ checkedValue: 'agree' }, { checkedValue: 'disagree' }],
  },
]

test('동의 상태 없으면 checkbox 값을 설정하지 않는다', () => {
  const out = resolveConsentCheckboxValues(sampleFields, {}, { claimData: {} })
  assert.equal('consent_p1_agree_1' in out, false)
  assert.equal('consent_p1_agree_2' in out, false)
})

test('companySpecificFields 동의 시 agree placement만 체크', () => {
  const out = resolveConsentCheckboxValues(
    sampleFields,
    {},
    {
      claimData: {
        companySpecificFields: {
          consent_p1_agree_1: '동의함',
          consent_p1_agree_2: 'true',
        },
      },
    },
  )
  assert.equal(out.consent_p1_agree_1, 'agree')
  assert.equal(out.consent_p1_agree_2, 'agree')
})

test('비동의/거부 값이면 체크하지 않음', () => {
  const out = resolveConsentCheckboxValues(
    sampleFields,
    {},
    {
      claimData: {
        companySpecificFields: {
          consent_p1_agree_1: 'no',
        },
      },
    },
  )
  assert.equal('consent_p1_agree_1' in out, false)
})