import assert from 'node:assert/strict'
import test from 'node:test'

import { gateSmsAiGroupMedicalFilter } from './aiSmsGroupMedicalGate.js'

const NOT_RECORDED_FILTER = {
  field: 'customer.medicalHistoryRecord',
  semanticKey: 'customer.medicalHistoryRecord',
  operator: 'EQ',
  value: 'NOT_RECORDED',
}

test('플래그 OFF → 403, shouldSearch false', () => {
  const gate = gateSmsAiGroupMedicalFilter(
    { filters: [NOT_RECORDED_FILTER], anyOf: [] },
    { SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'false' },
  )
  assert.equal(gate.ok, false)
  assert.equal(gate.status, 403)
  assert.equal(gate.shouldSearch, false)
})

test('anyOf 안 병력 조건 → 400 unsupported (플래그 ON)', () => {
  const gate = gateSmsAiGroupMedicalFilter(
    {
      filters: [],
      anyOf: [{ filters: [NOT_RECORDED_FILTER] }],
    },
    { SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'true' },
  )
  assert.equal(gate.ok, false)
  assert.equal(gate.status, 400)
  assert.equal(gate.code, 'UNSUPPORTED_MEDICAL_OR')
  assert.equal(gate.shouldSearch, false)
})

test('anyOf 안 병력 + 플래그 OFF → 403 우선', () => {
  const gate = gateSmsAiGroupMedicalFilter(
    {
      filters: [],
      anyOf: [{ filters: [NOT_RECORDED_FILTER] }],
    },
    {},
  )
  assert.equal(gate.ok, false)
  assert.equal(gate.status, 403)
})

test('루트 병력 2개 → 400', () => {
  const gate = gateSmsAiGroupMedicalFilter(
    { filters: [NOT_RECORDED_FILTER, NOT_RECORDED_FILTER], anyOf: [] },
    { SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'true' },
  )
  assert.equal(gate.ok, false)
  assert.equal(gate.code, 'UNSUPPORTED_MEDICAL')
})

test('NOT_RECORDED 외 값 → 400', () => {
  const gate = gateSmsAiGroupMedicalFilter(
    {
      filters: [{ ...NOT_RECORDED_FILTER, value: 'RECORDED' }],
      anyOf: [],
    },
    { SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'true' },
  )
  assert.equal(gate.ok, false)
})

test('루트 NOT_RECORDED + 플래그 ON → 통과', () => {
  const gate = gateSmsAiGroupMedicalFilter(
    { filters: [NOT_RECORDED_FILTER], anyOf: [] },
    { SMS_AI_GROUP_MEDICAL_FILTER_ENABLED: 'true' },
  )
  assert.equal(gate.ok, true)
  assert.equal(gate.medicalFilter?.value, 'NOT_RECORDED')
  assert.equal(gate.shouldSearch, true)
})