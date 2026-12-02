import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifyCustomerMedicalHistoryRecord,
  classifyTextBlob,
  MEDICAL_HISTORY_RECORD,
} from './classifyCustomerMedicalHistoryRecord.js'

function kindOf(note, medical = '') {
  return classifyCustomerMedicalHistoryRecord({
    notes: note ? { treatmentHistoryNote: note } : {},
    medical,
  }).kind
}

test('NULL/빈/공백 → NOT_RECORDED', () => {
  assert.equal(classifyCustomerMedicalHistoryRecord({ notes: {}, medical: '' }).kind, MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(classifyCustomerMedicalHistoryRecord({ notes: { treatmentHistoryNote: '   ' }, medical: null }).kind, MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(classifyTextBlob(''), MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(classifyTextBlob('   '), MEDICAL_HISTORY_RECORD.NOT_RECORDED)
})

test('명시적 없음·연락 예정 단독 → NOT_RECORDED', () => {
  assert.equal(kindOf('특이사항 없음'), MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(kindOf('연락 예정'), MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(kindOf('병력 없음'), MEDICAL_HISTORY_RECORD.NOT_RECORDED)
})

test('병력 없음 + 실제 기재 혼합 → RECORDED', () => {
  assert.equal(kindOf('병력 없음, 고혈압 약 복용 중'), MEDICAL_HISTORY_RECORD.RECORDED)
  assert.equal(kindOf('당뇨 치료 중, 상담 예정'), MEDICAL_HISTORY_RECORD.RECORDED)
})

test('부정+긍정 혼합 → RECORDED (쉼표 유무)', () => {
  assert.equal(kindOf('입원 이력 없음, 고혈압 약 복용 중'), MEDICAL_HISTORY_RECORD.RECORDED)
  assert.equal(kindOf('입원 이력 없음 고혈압 약 복용 중'), MEDICAL_HISTORY_RECORD.RECORDED)
  const noComma = classifyTextBlob('입원 이력 없음 고혈압 약 복용 중')
  assert.notEqual(noComma, MEDICAL_HISTORY_RECORD.NOT_RECORDED)
})

test('병력없음 그러나 당뇨 치료 → RECORDED', () => {
  assert.equal(kindOf('병력없음 그러나 당뇨 치료'), MEDICAL_HISTORY_RECORD.RECORDED)
})

test('보험 상품명 오탐 방지', () => {
  assert.equal(kindOf('암보험 가입 상담 예정'), MEDICAL_HISTORY_RECORD.NOT_RECORDED)
  assert.equal(kindOf('갑상선암 수술'), MEDICAL_HISTORY_RECORD.RECORDED)
})

test('질병·치료·입원·수술·투약 → RECORDED', () => {
  assert.equal(kindOf('2020년 맹장 수술'), MEDICAL_HISTORY_RECORD.RECORDED)
  assert.equal(
    classifyCustomerMedicalHistoryRecord({ notes: { medicationHistoryNote: '고혈압약 복용 중' } }).kind,
    MEDICAL_HISTORY_RECORD.RECORDED,
  )
})

test('모호 표현 → NEEDS_REVIEW', () => {
  assert.equal(kindOf('건강검진에서 재검 권유'), MEDICAL_HISTORY_RECORD.NEEDS_REVIEW)
  assert.equal(kindOf('과거에 뭔가 있었던 것 같음'), MEDICAL_HISTORY_RECORD.NEEDS_REVIEW)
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