import {
  DEFAULT_ANNUAL_BONUS_USAGE_MONTHS,
  DEFAULT_ANNUAL_BASE_USAGE_MONTHS,
  DEFAULT_ANNUAL_PLAN_CODE,
  SEED_DEFAULT_ANNUAL_TOTAL,
} from './independentPlanPolicy.js'
import { splitVatInclusiveTotal } from '../lib/billingAmounts.js'

/**
 * PHASE5 — 월간·연간 독립 요금제 (추가형·재실행 안전).
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 */
export async function ensureIndependentBillingPlansSchema(executor) {
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS base_usage_months INTEGER NOT NULL DEFAULT 1
  `)
  await executor.query(`
    ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS bonus_usage_months INTEGER NOT NULL DEFAULT 0
  `)
  await executor.query(`
    UPDATE billing_plans
    SET cycle = 'monthly'
    WHERE cycle IS NULL OR TRIM(cycle) = '' OR LOWER(TRIM(cycle)) NOT IN ('monthly', 'yearly')
  `)
  await executor.query(`
    UPDATE billing_plans
    SET base_usage_months = 1
    WHERE base_usage_months IS NULL OR base_usage_months < 1
  `)
  await executor.query(`
    UPDATE billing_plans
    SET bonus_usage_months = 0
    WHERE bonus_usage_months IS NULL OR bonus_usage_months < 0
  `)

  await executor.query(`
    ALTER TABLE ga_billing_settings
    ADD COLUMN IF NOT EXISTS yearly_plan_code TEXT REFERENCES billing_plans(code)
  `)
  await executor.query(`
    ALTER TABLE ga_billing_settings
    ALTER COLUMN default_plan_code DROP NOT NULL
  `)

  const split = splitVatInclusiveTotal(SEED_DEFAULT_ANNUAL_TOTAL, { applyVat: true, vatRate: 0.1 })
  await executor.query(
    `
    INSERT INTO billing_plans (
      code, name, amount, supply_amount, vat_rate, apply_vat, cycle, is_active,
      allows_referral_discount, referral_discount_start_count, referral_discount_unit_supply_amount,
      monthly_total, monthly_price, monthly_vat,
      base_usage_months, bonus_usage_months
    )
    VALUES (
      $1, '보험 CRM 연간 요금제', $2, $3, 0.1, true, 'yearly', true,
      true, 1, 3000,
      $2, $3, $4,
      $5, $6
    )
    ON CONFLICT (code) DO NOTHING
    `,
    [
      DEFAULT_ANNUAL_PLAN_CODE,
      split.totalAmount,
      split.supplyAmount,
      split.vatAmount,
      DEFAULT_ANNUAL_BASE_USAGE_MONTHS,
      DEFAULT_ANNUAL_BONUS_USAGE_MONTHS,
    ],
  )
}