import assert from 'node:assert/strict'
import test from 'node:test'
import { addCalendarMonthsKst } from '../insurance-billing/billingPeriodDate.js'
import { resolveNextPeriodEnd } from '../insurance-billing/billingPeriodDate.js'
import { ensureIndependentBillingPlansSchema } from './ensureIndependentBillingPlansSchema.js'
import {
  DEFAULT_ANNUAL_PLAN_CODE,
  isLegacyDerivedAnnualCharge,
  resolvePlanPaymentAmountsFromRow,
  resolveSubscriptionUsageMonths,
  SEED_DEFAULT_ANNUAL_TOTAL,
} from './independentPlanPolicy.js'
import {
  resolveChargePlanCodeForUser,
  resolveGaEffectivePlanCodes,
} from './gaPlanAssignment.js'
import { resolvePlanPaymentAmounts } from '../insurance-billing/subscriptionLifecycle.js'
import { calculateReferralDiscountForPlan, buildPlanDefinitionFromDbRow } from '../lib/pricingPolicy.js'

const monthlyPlanRow = {
  code: 'insurance_basic',
  cycle: 'monthly',
  monthly_total: 8800,
  amount: 8800,
  apply_vat: true,
  vat_rate: 0.1,
  base_usage_months: 1,
  bonus_usage_months: 0,
}

const annualPlanRow = {
  code: DEFAULT_ANNUAL_PLAN_CODE,
  cycle: 'yearly',
  amount: SEED_DEFAULT_ANNUAL_TOTAL,
  monthly_total: SEED_DEFAULT_ANNUAL_TOTAL,
  apply_vat: true,
  vat_rate: 0.1,
  base_usage_months: 12,
  bonus_usage_months: 2,
}

test('독립 연간 요금제: 청구 178,800원 · 이용 14개월', () => {
  const amounts = resolvePlanPaymentAmountsFromRow(annualPlanRow, 'yearly')
  assert.equal(amounts.totalAmount, 178800)
  assert.equal(resolveSubscriptionUsageMonths(annualPlanRow, 'yearly'), 14)
  const end = resolveNextPeriodEnd('2026-01-15T00:00:00+09:00', 'yearly', { usageMonths: 14 })
  assert.equal(end.toISOString(), addCalendarMonthsKst('2026-01-15T00:00:00+09:00', 14).toISOString())
})

test('독립 연간 행에 monthly 청구 시도는 거부', () => {
  assert.throws(
    () => resolvePlanPaymentAmountsFromRow(annualPlanRow, 'monthly'),
    /invalid_monthly_charge_for_yearly_plan_row/,
  )
})

test('cycle 포함 시 독립 연간 yearly 청구는 ×10 레거시가 아님', () => {
  assert.equal(resolvePlanPaymentAmountsFromRow(annualPlanRow, 'yearly').totalAmount, 178800)
  const missingCycle = { ...annualPlanRow, cycle: undefined }
  assert.equal(resolvePlanPaymentAmountsFromRow(missingCycle, 'yearly').totalAmount, 1788000)
})

test('레거시: 월간 요금제 행 + yearly 청구는 월×10 · 이용 12개월 유지', () => {
  assert.equal(isLegacyDerivedAnnualCharge(monthlyPlanRow, 'yearly'), true)
  const yearly = resolvePlanPaymentAmounts(monthlyPlanRow, 'yearly')
  assert.equal(yearly.totalAmount, 88000)
  assert.equal(resolveSubscriptionUsageMonths(monthlyPlanRow, 'yearly'), 12)
})

test('추천 할인 회귀: 요금제별 단위·상한 동일', () => {
  const plan = buildPlanDefinitionFromDbRow({
    ...monthlyPlanRow,
    name: 'basic',
    allows_referral_discount: true,
    referral_discount_unit_supply_amount: 3000,
  })
  const d = calculateReferralDiscountForPlan(plan, 2)
  assert.equal(d.appliedReferralCount, 2)
  assert.equal(d.referralDiscountAmount, 6000)
  assert.equal(plan.totalAmount - d.referralDiscountAmount, 2800)
})

test('신규 연간 청구: 기본 insurance_annual (GA 미지정)', async () => {
  const executor = {
    query: async (sql, params = []) => {
      if (String(sql).includes('FROM users') && String(sql).includes('ga_id')) {
        return { rows: [{ ga_id: 1 }], rowCount: 1 }
      }
      if (String(sql).includes('FROM ga_billing_settings')) {
        return { rows: [], rowCount: 0 }
      }
      if (String(sql).includes('FROM billing_plans') && params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        const annualRow = {
          code: DEFAULT_ANNUAL_PLAN_CODE,
          amount: SEED_DEFAULT_ANNUAL_TOTAL,
          is_active: true,
          cycle: 'yearly',
          name: 'Annual',
        }
        if (String(sql).includes('SELECT code')) {
          return { rows: [{ code: annualRow.code }], rowCount: 1 }
        }
        return { rows: [annualRow], rowCount: 1 }
      }
      if (String(sql).includes("cycle = 'yearly'") && String(sql).includes('is_active')) {
        return { rows: [{ code: DEFAULT_ANNUAL_PLAN_CODE }], rowCount: 1 }
      }
      if (String(sql).includes('override_plan_code')) {
        return { rows: [{ ga_id: 1, override_plan_code: null }], rowCount: 1 }
      }
      if (String(sql).includes('FROM billing_plans') && params?.[0] === 'insurance_basic') {
        return {
          rows: [{ code: 'insurance_basic', amount: 14900, is_active: true, cycle: 'monthly', name: 'Basic' }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const code = await resolveChargePlanCodeForUser(executor, 'u1', 'yearly')
  assert.equal(code, DEFAULT_ANNUAL_PLAN_CODE)
})

test('활성 독립 연간 없음 → 레거시 월간 행으로 연간 청구 (기존 안전 처리)', async () => {
  const executor = {
    query: async (sql, params = []) => {
      if (String(sql).includes('FROM users') && String(sql).includes('ga_id')) {
        return { rows: [{ ga_id: 2 }], rowCount: 1 }
      }
      if (String(sql).includes('FROM ga_billing_settings')) {
        return { rows: [], rowCount: 0 }
      }
      if (params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        return { rows: [], rowCount: 0 }
      }
      if (String(sql).includes("cycle = 'yearly'") && String(sql).includes('is_active')) {
        return { rows: [], rowCount: 0 }
      }
      if (String(sql).includes('FROM billing_plans') && params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        return {
          rows: [{ code: DEFAULT_ANNUAL_PLAN_CODE, amount: SEED_DEFAULT_ANNUAL_TOTAL, is_active: false, cycle: 'yearly' }],
          rowCount: 1,
        }
      }
      if (String(sql).includes('override_plan_code')) {
        return { rows: [{ ga_id: 2, override_plan_code: null }], rowCount: 1 }
      }
      if (String(sql).includes('FROM billing_plans') && params?.[0] === 'insurance_basic') {
        return {
          rows: [{ code: 'insurance_basic', amount: 14900, is_active: true, cycle: 'monthly', name: 'Basic' }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const code = await resolveChargePlanCodeForUser(executor, 'u2', 'yearly')
  assert.equal(code, 'insurance_basic')
})

test('GA 지정: 연간 plan code 우선순위', async () => {
  const calls = []
  const executor = {
    query: async (sql, params = []) => {
      calls.push(String(sql))
      if (String(sql).includes('FROM ga_billing_settings') && String(sql).includes('default_plan_code')) {
        return { rows: [{ default_plan_code: 'plan_a', yearly_plan_code: 'plan_y' }], rowCount: 1 }
      }
      if (String(sql).includes('yearly_plan_code') && String(sql).includes('ga_id')) {
        return { rows: [{ yearly_plan_code: 'plan_y' }], rowCount: 1 }
      }
      if (String(sql).includes("code = $1") && params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        return { rows: [{ code: DEFAULT_ANNUAL_PLAN_CODE }], rowCount: 1 }
      }
      if (String(sql).includes("FROM billing_plans") && String(sql).includes("cycle = 'yearly'")) {
        return { rows: [], rowCount: 0 }
      }
      if (String(sql).includes('FROM users')) {
        return { rows: [{ ga_id: 9 }], rowCount: 1 }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const codes = await resolveGaEffectivePlanCodes(executor, 9)
  assert.equal(codes.monthlyPlanCode, 'plan_a')
  assert.equal(codes.yearlyPlanCode, 'plan_y')
})

test('사용자 yearly 청구 plan: GA 연간 지정', async () => {
  const executor = {
    query: async (sql, params = []) => {
      if (String(sql).includes('FROM users') && String(sql).includes('ga_id')) {
        return { rows: [{ ga_id: 3 }], rowCount: 1 }
      }
      if (String(sql).includes('FROM ga_billing_settings')) {
        return { rows: [{ default_plan_code: 'insurance_basic', yearly_plan_code: 'custom_annual' }], rowCount: 1 }
      }
      if (params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        return { rows: [], rowCount: 0 }
      }
      if (String(sql).includes('override_plan_code')) {
        return { rows: [{ ga_id: 3, override_plan_code: null }], rowCount: 1 }
      }
      if (String(sql).includes('FROM billing_plans') && params?.[0] === 'custom_annual') {
        return {
          rows: [{ code: 'custom_annual', amount: 178800, is_active: true, cycle: 'yearly' }],
          rowCount: 1,
        }
      }
      if (String(sql).includes('FROM billing_plans') && params?.[0] === 'insurance_basic') {
        return {
          rows: [{ code: 'insurance_basic', amount: 8800, is_active: true, cycle: 'monthly' }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const code = await resolveChargePlanCodeForUser(executor, 'user-1', 'yearly')
  assert.equal(code, 'custom_annual')
})

test('마이그레이션 ensureIndependentBillingPlansSchema 재실행 안전', async () => {
  const state = { annualInserted: 0 }
  const executor = {
    query: async (sql, params) => {
      const q = String(sql)
      if (q.includes('INSERT INTO billing_plans') && params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        state.annualInserted += 1
      }
      return { rows: [], rowCount: 0 }
    },
  }
  await ensureIndependentBillingPlansSchema(executor)
  await ensureIndependentBillingPlansSchema(executor)
  assert.equal(state.annualInserted, 2)
})