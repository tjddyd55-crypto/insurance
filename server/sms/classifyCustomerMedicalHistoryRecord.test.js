import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifyCustomerMedicalHistoryRecord,
  MEDICAL_HISTORY_RECORD,
} from './classifyCustomerMedicalHistoryRecord.js'

test('NULL/빈/공백 → NOT_RECORDED', () => {
  assert.equal(classifyCustomerMedicalHistoryRecord({ notes: {}, medical: '' }).kind, MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(classifyCustomerMedicalHistoryRecord({ notes: { treatmentHistoryNote: '   ' }, medical: null }).kind, MEDICAL_HISTORY_RECORD.NOT_RECORDED)
})

test('명시적 없음·상담 예정 → NOT_RECORDED', () => {
  assert.equal(
    classifyCustomerMedicalHistoryRecord({ notes: { treatmentHistoryNote: '병력 없음' } }).kind,
    MEDICAL_HISTORY_RECORD.NOT_RECORDED,
  )
  assert.equal(
    classifyCustomerMedicalHistoryRecord({ notes: { treatmentHistoryNote: '상담 예정' } }).kind,
    MEDICAL_HISTORY_RECORD.NOT_RECORDED,
  )
})

test('질병·치료·입원·수술·투약 → RECORDED', () => {
  assert.equal(
    classifyCustomerMedicalHistoryRecord({ notes: { treatmentHistoryNote: '2020년 맹장 수술' } }).kind,
    MEDICAL_HISTORY_RECORD.RECORDED,
  )
  assert.equal(
    classifyCustomerMedicalHistoryRecord({ notes: { medicationHistoryNote: '고혈압약 복용 중' } }).kind,
    MEDICAL_HISTORY_RECORD.RECORDED,
  )
})

test('부정+긍정 혼합 절 → RECORDED', () => {
  assert.equal(
    classifyCustomerMedicalHistoryRecord({
      notes: { treatmentHistoryNote: '입원 이력 없음, 고혈압 약 복용 중' },
    }).kind,
    MEDICAL_HISTORY_RECORD.RECORDED,
  )
})

test('구조화·레거시 충돌 → NEEDS_REVIEW', () => {
  assert.equal(
    classifyCustomerMedicalHistoryRecord({
      notes: { treatmentHistoryNote: '병력 없음' },
      medical: '당뇨 진단 이력 있음',
    }).kind,
    MEDICAL_HISTORY_RECORD.NEEDS_REVIEW,
  )
})

test('모호 표현 → NEEDS_REVIEW', () => {
  assert.equal(
    classifyCustomerMedicalHistoryRecord({ notes: { treatmentHistoryNote: '과거에 뭔가 있었던 것 같음' } }).kind,
    MEDICAL_HISTORY_RECORD.NEEDS_REVIEW,
  )
})