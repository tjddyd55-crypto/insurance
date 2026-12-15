import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getGaBillingPlansForUser,
  resolvePromotionPlanCodeForUser,
  updateGaBillingPlanAssignment,
} from './gaPlanAssignment.js'
import { DEFAULT_ANNUAL_PLAN_CODE } from './independentPlanPolicy.js'

function gaAssignmentExecutor(state) {
  return {
    query: async (sql, params = []) => {
      const q = String(sql)
      if (q.includes('FROM users u') && q.includes('LEFT JOIN user_billing_settings')) {
        const userId = String(params[0])
        return {
          rows: [{
            ga_id: state.gaId ?? 1,
            override_plan_code: state.userOverrides?.[userId] ?? null,
          }],
          rowCount: 1,
        }
      }
      if (q.includes('FROM users') && q.includes('ga_id') && q.includes('is_deleted')) {
        return { rows: [{ ga_id: state.gaId ?? 1 }], rowCount: 1 }
      }
      if (q.includes('yearly_plan_code') && q.includes('ga_id = $1')) {
        const gaId = Number(params[0])
        const y = state.gaSettings?.[gaId]?.yearly_plan_code
        return { rows: y ? [{ yearly_plan_code: y }] : [], rowCount: y ? 1 : 0 }
      }
      if (q.includes('FROM ga_billing_settings') && q.includes('default_plan_code')) {
        const gaId = Number(params[0])
        const row = state.gaSettings?.[gaId]
        if (!row) return { rows: [], rowCount: 0 }
        return {
          rows: [{ default_plan_code: row.default_plan_code, yearly_plan_code: row.yearly_plan_code }],
          rowCount: 1,
        }
      }
      if (q.includes('FROM ga_billing_settings') && q.includes('WHERE ga_id')) {
        const gaId = Number(params[0])
        return { rows: state.gaSettings?.[gaId] ? [{ ga_id: gaId }] : [], rowCount: state.gaSettings?.[gaId] ? 1 : 0 }
      }
      if (q.includes('SELECT id FROM ga_companies')) {
        return { rows: [{ id: params[0] }], rowCount: 1 }
      }
      if (q.includes('UPDATE ga_billing_settings')) {
        const gaId = Number(params[0])
        state.gaSettings[gaId] = state.gaSettings[gaId] ?? {}
        if (q.includes('default_plan_code = NULL')) {
          state.gaSettings[gaId].default_plan_code = null
        }
        if (q.includes('yearly_plan_code = $2')) {
          state.gaSettings[gaId].yearly_plan_code = params[1]
        }
        if (q.includes('SET default_plan_code = EXCLUDED')) {
          state.gaSettings[gaId].default_plan_code = params[1]
        }
        if (q.includes('DELETE FROM ga_billing_settings')) {
          delete state.gaSettings[gaId]
        }
        return { rows: [], rowCount: 1 }
      }
      if (q.includes('INSERT INTO ga_billing_settings')) {
        const gaId = Number(params[0])
        if (params.length === 2 && q.includes('default_plan_code, yearly_plan_code')) {
          state.gaSettings[gaId] = { default_plan_code: null, yearly_plan_code: params[1] }
        } else {
          state.gaSettings[gaId] = {
            default_plan_code: params[1] ?? null,
            yearly_plan_code: params[2] ?? null,
          }
        }
        return { rows: [], rowCount: 1 }
      }
      if (q.includes('FROM billing_plans')) {
        const code = String(params[0])
        const plan = state.plans[code]
        return { rows: plan ? [plan] : [], rowCount: plan ? 1 : 0 }
      }
      if (q.includes("cycle = 'yearly'") && q.includes('is_active')) {
        return { rows: [{ code: DEFAULT_ANNUAL_PLAN_CODE }], rowCount: 1 }
      }
      return { rows: [], rowCount: 0 }
    },
  }
}

const basePlans = {
  insurance_basic: {
    code: 'insurance_basic',
    name: 'Basic',
    amount: 14900,
    monthly_total: 14900,
    is_active: true,
    cycle: 'monthly',
    apply_vat: true,
    vat_rate: 0.1,
    base_usage_months: 1,
    bonus_usage_months: 0,
  },
  ga_monthly: {
    code: 'ga_monthly',
    name: 'GA',
    amount: 12000,
    monthly_total: 12000,
    is_active: true,
    cycle: 'monthly',
    apply_vat: true,
    vat_rate: 0.1,
    base_usage_months: 1,
    bonus_usage_months: 0,
  },
  user_override_plan: {
    code: 'user_override_plan',
    name: 'Override',
    amount: 9900,
    monthly_total: 9900,
    is_active: true,
    cycle: 'monthly',
    apply_vat: true,
    vat_rate: 0.1,
    base_usage_months: 1,
    bonus_usage_months: 0,
  },
  insurance_annual: {
    code: DEFAULT_ANNUAL_PLAN_CODE,
    name: 'Annual',
    amount: 178800,
    monthly_total: 178800,
    is_active: true,
    cycle: 'yearly',
    apply_vat: true,
    vat_rate: 0.1,
    base_usage_months: 12,
    bonus_usage_months: 2,
  },
}

test('GA 월간 지정 해제 시 연간 지정 유지', async () => {
  const state = {
    gaId: 5,
    gaSettings: {
      5: { default_plan_code: 'ga_monthly', yearly_plan_code: DEFAULT_ANNUAL_PLAN_CODE },
    },
    plans: basePlans,
    gaExists: { 5: true },
  }
  const executor = gaAssignmentExecutor(state)
  await updateGaBillingPlanAssignment(executor, 5, { monthlyPlanCode: '' })
  assert.equal(state.gaSettings[5].default_plan_code, null)
  assert.equal(state.gaSettings[5].yearly_plan_code, DEFAULT_ANNUAL_PLAN_CODE)
})

test('연간만 지정 시 default_plan_code를 시스템 기본으로 고정하지 않음', async () => {
  const state = {
    gaId: 7,
    gaSettings: {},
    plans: basePlans,
    gaExists: { 7: true },
  }
  const executor = gaAssignmentExecutor(state)
  await updateGaBillingPlanAssignment(executor, 7, { yearlyPlanCode: DEFAULT_ANNUAL_PLAN_CODE })
  assert.equal(state.gaSettings[7].default_plan_code, null)
  assert.equal(state.gaSettings[7].yearly_plan_code, DEFAULT_ANNUAL_PLAN_CODE)
})

test('체크아웃 월간 offer는 사용자 override 우선', async () => {
  const state = {
    gaId: 3,
    gaSettings: { 3: { default_plan_code: 'ga_monthly', yearly_plan_code: DEFAULT_ANNUAL_PLAN_CODE } },
    plans: basePlans,
    userOverrides: { u1: 'user_override_plan' },
  }
  const executor = gaAssignmentExecutor(state)
  const plans = await getGaBillingPlansForUser(executor, 'u1')
  assert.equal(plans.monthly.chargePlanCode, 'user_override_plan')
  assert.equal(plans.monthly.totalAmount, 9900)
})

test('연간 청구 plan 명시 시 쿠폰 매칭은 월간 catalog code', async () => {
  const state = {
    gaId: 3,
    gaSettings: { 3: { default_plan_code: 'ga_monthly' } },
    plans: basePlans,
    userOverrides: {},
  }
  const executor = gaAssignmentExecutor(state)
  const promoCode = await resolvePromotionPlanCodeForUser(executor, 'u1', {
    explicitPlanCode: DEFAULT_ANNUAL_PLAN_CODE,
  })
  assert.equal(promoCode, 'ga_monthly')
})