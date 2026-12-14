import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assessGeneratedMessageCompliance,
  classifyAiRecurringMessageCompliance,
} from './smsAiRecurringCompliance.js'

test('classify — general health greeting without product guidance', () => {
  const r = classifyAiRecurringMessageCompliance(
    '안녕하세요 {고객명}. 환절기 건강 유의하시고 암보험·실손보험 점검 시기를 참고해 보세요.',
    [],
  )
  assert.equal(r.category, 'general')
  assert.equal(r.reasons.length, 0)
})

test('classify — premium mention is product_guidance even with reference', () => {
  const refs = [{ insurer: 'A생명', product: 'p', summary: '월 3만원', normalizedText: '월3만원' }]
  const r = classifyAiRecurringMessageCompliance('안녕 {고객명}. 월 3만원 보험료 안내입니다.', refs)
  assert.equal(r.category, 'product_guidance')
  assert.ok(r.reasons.includes('premium_or_coverage_amount'))
})

test('assessGeneratedMessageCompliance — auto mode would require review for insurer product', () => {
  const refs = [{ insurer: '가상A생명', product: '든든보험', summary: '든든', normalizedText: '든든보험' }]
  const r = assessGeneratedMessageCompliance('안녕 {고객명}. 가상A생명 든든보험 관련 안내입니다.', refs)
  assert.equal(r.requiresReview, true)
  assert.match(String(r.reviewReason), /specific_insurer_product/)
  assert.equal(r.complianceCategory, 'product_guidance')
})