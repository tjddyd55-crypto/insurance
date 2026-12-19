import assert from 'node:assert/strict'
import test from 'node:test'

import { registerPublicIntroductionApi } from './registerPublicIntroductionApi.js'
import {
  buildIntroductionPricingPayload,
  mapIntroductionAnnualPlan,
  mapIntroductionMonthlyPlan,
} from './introductionPublicPricing.js'
import {
  isIntroPublicFreeMonthsPromotion,
  resolveIntroductionPublicCoupon,
} from './introductionPublicCoupon.js'

const MONTHLY_ROW = {
  code: 'insurance_basic',
  name: '월간 플랜',
  amount: 14900,
  is_active: true,
  base_usage_months: 1,
  bonus_usage_months: 0,
  cycle: 'monthly',
}

const ANNUAL_ROW = {
  code: 'insurance_annual',
  name: '연간 플랜',
  amount: 178800,
  is_active: true,
  base_usage_months: 12,
  bonus_usage_months: 2,
  cycle: 'yearly',
}

const GA_ROW = {
  code: 'ga_custom_plan',
  name: 'GA 전용',
  amount: 9900,
  is_active: true,
  base_usage_months: 1,
  bonus_usage_months: 0,
  cycle: 'monthly',
}

/** @param {Map<string, object | null | undefined>} planByCode */
function createBillingPlanExecutor(planByCode) {
  return {
    query: async (sql, params) => {
      const text = String(sql)
      if (text.includes('FROM billing_plans')) {
        const code = params?.[0]
        const row = planByCode.get(code)
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 }
      }
      if (text.includes('FROM promotion_codes')) {
        return { rows: [], rowCount: 0 }
      }
      return { rows: [], rowCount: 0 }
    },
  }
}

function mapPromotionDbRow(row) {
  return {
    id: row.id ?? 1,
    code: row.code,
    code_normalized: row.code_normalized ?? String(row.code).toUpperCase(),
    code_type: row.code_type ?? 'discount',
    discount_type: row.discount_type ?? 'first_month_free',
    discount_amount: null,
    discount_percent: null,
    duration_months: row.duration_months,
    starts_at: row.starts_at ?? null,
    ends_at: row.ends_at ?? null,
    max_uses: row.max_uses ?? null,
    used_count: row.used_count ?? 0,
    per_account_limit: 1,
    owner_name: null,
    owner_type: 'normal',
    memo: null,
    is_active: row.is_active !== false,
    deleted_at: row.deleted_at ?? null,
  }
}

/** @param {object | null} promoRow */
function createCouponExecutor(promoRow) {
  return {
    query: async (sql, params) => {
      const text = String(sql)
      if (text.includes('FROM promotion_codes') && text.includes('code_normalized')) {
        if (!promoRow) return { rows: [], rowCount: 0 }
        const norm = String(params?.[0] ?? '')
        const mapped = mapPromotionDbRow(promoRow)
        if (mapped.code_normalized !== norm) return { rows: [], rowCount: 0 }
        return { rows: [mapped], rowCount: 1 }
      }
      if (text.includes('FROM billing_plans')) {
        return { rows: [], rowCount: 0 }
      }
      return { rows: [], rowCount: 0 }
    },
  }
}

test('mapIntroductionMonthlyPlan returns null when row missing or inactive', () => {
  assert.equal(mapIntroductionMonthlyPlan(null), null)
  assert.equal(mapIntroductionMonthlyPlan({ ...MONTHLY_ROW, is_active: false }), null)
})

test('mapIntroductionMonthlyPlan maps amount and usage months from billing_plans row', () => {
  const mapped = mapIntroductionMonthlyPlan(MONTHLY_ROW)
  assert.deepEqual(mapped, {
    code: 'insurance_basic',
    name: '월간 플랜',
    totalAmount: 14900,
    usageMonths: 1,
  })
})

test('mapIntroductionAnnualPlan maps bonus and total usage months', () => {
  const mapped = mapIntroductionAnnualPlan(ANNUAL_ROW)
  assert.deepEqual(mapped, {
    code: 'insurance_annual',
    name: '연간 플랜',
    totalAmount: 178800,
    baseUsageMonths: 12,
    bonusUsageMonths: 2,
    totalUsageMonths: 14,
  })
})

test('buildIntroductionPricingPayload only exposes monthly and annual independent plans', async () => {
  const planByCode = new Map([
    ['insurance_basic', MONTHLY_ROW],
    ['insurance_annual', ANNUAL_ROW],
    ['ga_custom_plan', GA_ROW],
  ])
  const payload = await buildIntroductionPricingPayload(createBillingPlanExecutor(planByCode))
  assert.equal(payload.ok, true)
  assert.deepEqual(Object.keys(payload.plans).sort(), ['annual', 'monthly'])
  assert.equal(payload.plans.monthly?.code, 'insurance_basic')
  assert.equal(payload.plans.annual?.code, 'insurance_annual')
  assert.equal('ga_custom_plan' in payload.plans, false)
  assert.equal(payload.coupon, null)
})

test('buildIntroductionPricingPayload nulls inactive or missing plan rows', async () => {
  const planByCode = new Map([
    ['insurance_basic', { ...MONTHLY_ROW, is_active: false }],
    ['insurance_annual', null],
  ])
  const payload = await buildIntroductionPricingPayload(createBillingPlanExecutor(planByCode))
  assert.equal(payload.plans.monthly, null)
  assert.equal(payload.plans.annual, null)
})

test('isIntroPublicFreeMonthsPromotion requires first_month_free and duration_months', () => {
  assert.equal(
    isIntroPublicFreeMonthsPromotion({
      discountType: 'first_month_free',
      durationMonths: 2,
    }),
    true,
  )
  assert.equal(
    isIntroPublicFreeMonthsPromotion({
      discountType: 'first_month_percent',
      durationMonths: 2,
    }),
    false,
  )
})

test('resolveIntroductionPublicCoupon returns coupon when promotion_codes row is valid', async () => {
  const now = new Date('2026-06-01T12:00:00.000Z')
  const row = {
    code: 'U7YLYCNU',
    code_normalized: 'U7YLYCNU',
    discount_type: 'first_month_free',
    duration_months: 1,
    is_active: true,
    deleted_at: null,
    starts_at: '2026-01-01T00:00:00.000Z',
    ends_at: '2027-01-01T00:00:00.000Z',
    max_uses: 100,
    used_count: 10,
  }
  const coupon = await resolveIntroductionPublicCoupon(createCouponExecutor(row), {
    couponCodeRaw: 'u7ylycnu',
    now,
  })
  assert.ok(coupon)
  assert.equal(coupon.code, 'U7YLYCNU')
  assert.equal(coupon.freeMonths, 1)
  assert.equal(coupon.title, '1개월 무료 쿠폰')
  assert.match(coupon.description, /1개월 무료/)
})

test('resolveIntroductionPublicCoupon returns null when expired, exhausted, or missing', async () => {
  const now = new Date('2026-06-01T12:00:00.000Z')
  const base = {
    code: 'U7YLYCNU',
    code_normalized: 'U7YLYCNU',
    discount_type: 'first_month_free',
    duration_months: 1,
    is_active: true,
    deleted_at: null,
    starts_at: '2026-01-01T00:00:00.000Z',
    ends_at: '2027-01-01T00:00:00.000Z',
    max_uses: 5,
    used_count: 2,
  }

  assert.equal(
    await resolveIntroductionPublicCoupon(createCouponExecutor(null), { couponCodeRaw: 'U7YLYCNU', now }),
    null,
  )

  assert.equal(
    await resolveIntroductionPublicCoupon(createCouponExecutor({ ...base, ends_at: '2026-01-01T00:00:00.000Z' }), {
      couponCodeRaw: 'U7YLYCNU',
      now,
    }),
    null,
  )

  assert.equal(
    await resolveIntroductionPublicCoupon(createCouponExecutor({ ...base, used_count: 5 }), {
      couponCodeRaw: 'U7YLYCNU',
      now,
    }),
    null,
  )
})

test('registerPublicIntroductionApi pricing route returns contract shape and no-store cache', async () => {
  const routes = new Map()
  const router = {
    get(path, handler) {
      routes.set(`get ${path}`, handler)
    },
  }
  const executor = createBillingPlanExecutor(
    new Map([
      ['insurance_basic', MONTHLY_ROW],
      ['insurance_annual', ANNUAL_ROW],
    ]),
  )
  registerPublicIntroductionApi(router, { pool: executor })

  const handler = routes.get('get /public/introduction/pricing')
  assert.ok(handler)

  const headers = {}
  const res = {
    statusCode: 200,
    body: null,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(data) {
      this.body = data
      return this
    },
  }

  await handler({}, res)
  assert.equal(res.statusCode, 200)
  assert.equal(headers['cache-control'], 'no-store')
  assert.equal(res.body.ok, true)
  assert.equal(res.body.plans.monthly.totalAmount, 14900)
  assert.equal(res.body.plans.annual.totalUsageMonths, 14)
})
test('공개 코드와 일치하는 유효한 구독 무료 쿠폰만 소개 페이지에 노출한다', async () => {
  const row = { type: 'free_months', free_months: 2, is_active: true, owner_name: 'private' }
  const resolve = (overrides = {}) => resolveIntroductionPublicCoupon({
    async query(sql, params) {
      assert.match(sql, /^\s*SELECT/i)
      assert.equal(params[0], 'PUBLIC01')
      if (!sql.includes('FROM billing_promotion_codes')) return { rows: [], rowCount: 0 }
      return { rows: [{ ...row, ...overrides }], rowCount: 1 }
    },
  }, { couponCodeRaw: 'public01' })
  const coupon = await resolve()
  assert.equal(coupon.code, 'PUBLIC01')
  assert.equal(coupon.freeMonths, 2)
  assert.deepEqual(Object.keys(coupon).sort(), ['code', 'description', 'freeMonths', 'title'])
  for (const invalid of [
    { is_active: false }, { deleted_at: new Date() }, { ends_at: '2000-01-01' },
    { starts_at: '2100-01-01' }, { type: 'amount_off' }, { free_months: 0 },
    { max_redemptions: 5, used_count: 5 }, { applies_to_plan_code: 'ga_custom_plan' },
  ]) assert.equal(await resolve(invalid), null)
})
