import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BILLING_PLANS,
  buildPlanDefinitionFromDbRow,
  calculateDiscountedTotalAmount,
  calculateVatIncludedPrice,
  formatDisplayPriceWithVatNote,
  resolveBillingPlan,
} from './pricingPolicy.js'

test('calculateVatIncludedPrice: 기본 8,000 → 8,800', () => {
  const priced = calculateVatIncludedPrice(8000)
  assert.equal(priced.supplyAmount, 8000)
  assert.equal(priced.vatAmount, 800)
  assert.equal(priced.totalAmount, 8800)
})

test('calculateVatIncludedPrice: 할인 5,000 → 5,500', () => {
  const priced = calculateVatIncludedPrice(5000)
  assert.equal(priced.supplyAmount, 5000)
  assert.equal(priced.vatAmount, 500)
  assert.equal(priced.totalAmount, 5500)
})

test('BILLING_PLANS STANDARD / DISCOUNT', () => {
  assert.equal(BILLING_PLANS.STANDARD_MONTHLY.totalAmount, 8800)
  assert.equal(BILLING_PLANS.DISCOUNT_MONTHLY.totalAmount, 5500)
})

test('resolveBillingPlan: db code monthly_basic', () => {
  const plan = resolveBillingPlan('monthly_basic')
  assert.equal(plan.key, 'STANDARD_MONTHLY')
  assert.equal(plan.totalAmount, 8800)
})

test('formatDisplayPriceWithVatNote: 연간은 / 연', () => {
  assert.equal(formatDisplayPriceWithVatNote(178800, 'yearly'), '178,800원 / 연 (VAT 포함)')
  assert.equal(formatDisplayPriceWithVatNote(8800, 'monthly'), '8,800원 / 월 (VAT 포함)')
})

test('buildPlanDefinitionFromDbRow: cycle yearly → / 연 표기', () => {
  const plan = buildPlanDefinitionFromDbRow({
    code: 'insurance_annual',
    name: '보험 CRM 연간 요금제',
    amount: 178800,
    cycle: 'yearly',
    apply_vat: true,
  })
  assert.equal(plan.displayPriceWithVatNote, '178,800원 / 연 (VAT 포함)')
})

test('calculateDiscountedTotalAmount: 공급가 2,000 할인 → 6,600 결제', () => {
  const priced = calculateDiscountedTotalAmount(8000, 2000)
  assert.equal(priced.supplyAmount, 6000)
  assert.equal(priced.totalAmount, 6600)
})
