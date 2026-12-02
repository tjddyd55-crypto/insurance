import assert from 'node:assert/strict'
import test from 'node:test'

import {
  isSmsAiGroupMedicalFilterEnabled,
  SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE,
} from './smsAiGroupMedicalFilterConfig.js'

test('플래그 OFF 기본', () => {
  assert.equal(isSmsAiGroupMedicalFilterEnabled({}), false)
  assert.equal(isSmsAiGroupMedicalFilterEnabled({ SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'false' }), false)
  assert.match(SMS_AI_GROUP_MEDICAL_FILTER_DISABLED_MESSAGE, /비활성화/)
})

test('플래그 ON', () => {
  assert.equal(isSmsAiGroupMedicalFilterEnabled({ SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'true' }), true)
})