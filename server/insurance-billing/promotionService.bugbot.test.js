import assert from 'node:assert/strict'
import test from 'node:test'
import { validateInsurancePromotionCode } from './promotionService.js'
import { DEFAULT_ANNUAL_PLAN_CODE, SEED_DEFAULT_ANNUAL_TOTAL } from '../billing/independentPlanPolicy.js'

test('연간 독립 요금제 percent 쿠폰은 연간 금액 기준 할인', async () => {
  const executor = {
    query: async (sql, params = []) => {
      const q = String(sql)
      if (q.includes('FROM billing_promotion_codes')) {
        return {
          rows: [{
            id: 1,
            code: 'HALF',
            type: 'percent_off',
            percent_off: 50,
            is_active: true,
            deleted_at: null,
            used_count: 0,
            max_redemptions: null,
            applies_to_plan_code: 'insurance_basic',
          }],
          rowCount: 1,
        }
      }
      if (q.includes('billing_promotion_redemptions')) {
        return { rows: [], rowCount: 0 }
      }
      if (q.includes('FROM billing_plans')) {
        const code = String(params[0])
        if (code === DEFAULT_ANNUAL_PLAN_CODE) {
          return {
            rows: [{
              monthly_total: SEED_DEFAULT_ANNUAL_TOTAL,
              amount: SEED_DEFAULT_ANNUAL_TOTAL,
              apply_vat: true,
              vat_rate: 0.1,
              cycle: 'yearly',
              base_usage_months: 12,
              bonus_usage_months: 2,
            }],
            rowCount: 1,
          }
        }
        return { rows: [], rowCount: 0 }
      }
      return { rows: [], rowCount: 0 }
    },
  }

  const result = await validateInsurancePromotionCode(executor, {
    code: 'HALF',
    planCode: DEFAULT_ANNUAL_PLAN_CODE,
    promotionPlanCode: 'insurance_basic',
    billingCycle: 'yearly',
    userId: 'u1',
  })
  assert.equal(result.valid, true)
  assert.equal(result.finalAmount, 89400)
  assert.equal(result.discountAmount, 89400)
})