import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_ANNUAL_PLAN_CODE } from '../billing/independentPlanPolicy.js'
import { resolveRenewalChargePlanCode } from './renewalChargePlan.js'

const planRows = {
  insurance_basic: {
    code: 'insurance_basic',
    name: 'Basic',
    amount: 14900,
    monthly_total: 14900,
    cycle: 'monthly',
    apply_vat: true,
    vat_rate: 0.1,
    base_usage_months: 1,
    bonus_usage_months: 0,
  },
  [DEFAULT_ANNUAL_PLAN_CODE]: {
    code: DEFAULT_ANNUAL_PLAN_CODE,
    name: 'Annual',
    amount: 178800,
    monthly_total: 178800,
    cycle: 'yearly',
    apply_vat: true,
    vat_rate: 0.1,
    base_usage_months: 12,
    bonus_usage_months: 2,
  },
}

function renewalExecutor(state) {
  return {
    query: async (sql, params = []) => {
      const q = String(sql)
      if (q.includes('FROM billing_plans') && q.includes('cycle')) {
        const code = String(params[0])
        const row = planRows[code]
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 }
      }
      if (q.includes('FROM users') && q.includes('ga_id')) {
        return { rows: [{ ga_id: 1 }], rowCount: 1 }
      }
      if (q.includes('FROM users u') && q.includes('override_plan_code')) {
        return { rows: [{ ga_id: 1, override_plan_code: null }], rowCount: 1 }
      }
      if (q.includes('FROM ga_billing_settings')) {
        return { rows: [], rowCount: 0 }
      }
      if (q.includes('FROM billing_plans') && params?.[0] === DEFAULT_ANNUAL_PLAN_CODE) {
        return { rows: [{ code: DEFAULT_ANNUAL_PLAN_CODE }], rowCount: 1 }
      }
      if (q.includes("cycle = 'yearly'")) {
        return { rows: [{ code: DEFAULT_ANNUAL_PLAN_CODE }], rowCount: 1 }
      }
      if (state.chargeSpy) {
        state.chargeSpy(q, params)
      }
      return { rows: [], rowCount: 0 }
    },
  }
}

test('갱신 charge plan: 연간 구독 + 월간 전환 예약 → 월간 요금제', async () => {
  const state = { chargeSpy: null }
  state.chargeSpy = (q, params) => {
    if (String(q).includes('override_plan_code') || String(q).includes('ga_billing_settings')) return
  }
  const executor = renewalExecutor(state)
  const code = await resolveRenewalChargePlanCode(executor, 'user-1', {
    plan_code: DEFAULT_ANNUAL_PLAN_CODE,
    billing_cycle: 'yearly',
    pending_billing_cycle: 'monthly',
    status: 'active_paid',
  })
  assert.equal(code, 'insurance_basic')
})

test('갱신 charge plan: 월간 구독 + 연간 전환 예약 → 독립 연간 code', async () => {
  const executor = renewalExecutor({})
  const code = await resolveRenewalChargePlanCode(executor, 'user-2', {
    plan_code: 'insurance_basic',
    billing_cycle: 'monthly',
    pending_billing_cycle: 'yearly',
    status: 'active_paid',
  })
  assert.equal(code, DEFAULT_ANNUAL_PLAN_CODE)
})

test('갱신 charge plan: 레거시 연간은 월간 행 code 유지', async () => {
  const executor = renewalExecutor({})
  const code = await resolveRenewalChargePlanCode(executor, 'user-3', {
    plan_code: 'insurance_basic',
    billing_cycle: 'yearly',
    pending_billing_cycle: null,
    status: 'active_paid',
  })
  assert.equal(code, 'insurance_basic')
})