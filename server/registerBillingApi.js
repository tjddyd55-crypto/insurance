import {
  completeMockPayment,
  createPendingInvoice,
  getBillingMe,
  listBillingSubscriptionsAdmin,
  listInvoicesAdmin,
  listInvoicesForUser,
  updateBillingSubscriptionStatusAdmin,
} from './billing/billingService.js'
import {
  createBillingPlanAdmin,
  deleteBillingPlanAdmin,
  listBillingPlansAdmin,
  listBillingUsersAdmin,
  listGaBillingPlansAdmin,
  setBillingPlanActiveAdmin,
  updateBillingPlanAdmin,
  updateGaDefaultBillingPlan,
  updateUserBillingPlanOverride,
} from './billing/billingPlanService.js'
import { getGaBillingPlansForUser, updateGaBillingPlanAssignment } from './billing/gaPlanAssignment.js'
import { REFUND_POLICY_NOTICE } from './billing/policy.js'
import {
  getPaymentSettingsAdmin,
  updatePaymentSettings,
} from './billing/paymentSettings.js'
import { getPaymentSettingsPublicWithClientKey } from './billing/paymentSettingsResolve.js'
import { isSubscriptionSubjectRole } from './subscription/policy.js'
import {
  BASE_MONTHLY_PRICE,
  MAX_REFERRER_DISCOUNT_COUNT,
  REFEREE_FIRST_MONTH_DISCOUNT_AMOUNT,
} from './referrals/policy.js'
import { DEFAULT_REFERRAL_DISCOUNT_PER_USER } from './lib/billingAmounts.js'

/**
 * @param {import('express').Router} apiRouter
 * @param {object} ctx
 * @param {import('pg').Pool} ctx.pool
 * @param {Function} ctx.requireAuth
 * @param {Function} ctx.requireSuperAdmin
 * @param {Function} ctx.handleDbError
 */
export function registerBillingApi(apiRouter, ctx) {
  const { pool, requireAuth, requireSuperAdmin, handleDbError } = ctx

  function requireBillingSubject(req, res, next) {
    if (!isSubscriptionSubjectRole(req.user?.role)) {
      res.status(403).json({ message: '결제 기능을 이용할 수 없는 계정입니다.' })
      return
    }
    next()
  }

  function mapBillingError(e, res) {
    const code = e?.message ?? ''
    const table = /** @type {Record<string, { status: number; message: string }>} */ ({
      live_payment_not_enabled: { status: 400, message: '실결제 모드가 활성화되지 않았습니다.' },
      pending_invoice_exists: { status: 409, message: '이미 대기 중인 결제 요청이 있습니다.' },
      mock_pay_virtual_only: { status: 400, message: '가상 결제는 virtual 모드에서만 가능합니다.' },
      invoice_not_found: { status: 404, message: '결제 요청을 찾을 수 없습니다.' },
      invoice_not_pending: { status: 400, message: '대기 중인 결제만 처리할 수 있습니다.' },
      invalid_payment_mode: { status: 400, message: '결제 모드는 virtual 또는 live 여야 합니다.' },
      invalid_payment_provider: { status: 400, message: 'PG사 설정이 올바르지 않습니다.' },
      payment_widget_key_not_allowed: {
        status: 400,
        message: '결제위젯 키(gck/gsk)는 자동결제에 사용할 수 없습니다. API 개별연동 키(ck/sk)를 입력해 주세요.',
      },
      payment_client_key_prefix_invalid: {
        status: 400,
        message: '클라이언트 키는 test_ck_ 또는 live_ck_ 로 시작해야 합니다.',
      },
      payment_secret_key_prefix_invalid: {
        status: 400,
        message: '시크릿 키는 test_sk_ 또는 live_sk_ 로 시작해야 합니다.',
      },
      payment_client_key_mode_mismatch: {
        status: 400,
        message: '결제 모드와 클라이언트 키 종류가 일치하지 않습니다.',
      },
      payment_secret_key_mode_mismatch: {
        status: 400,
        message: '결제 모드와 시크릿 키 종류가 일치하지 않습니다.',
      },
      payment_key_pair_mismatch: {
        status: 400,
        message: '클라이언트 키와 시크릿 키의 TEST/LIVE 종류가 서로 다릅니다.',
      },
      payment_secret_storage_unavailable: {
        status: 400,
        message:
          '시크릿 키 저장을 위해 서버 PAYMENT_SETTINGS_SECRET_KEY 설정이 필요합니다. virtual 모드에서는 키 없이 운영할 수 있습니다.',
      },
      invalid_subscription_status: { status: 400, message: '구독 상태 값이 올바르지 않습니다.' },
      subscription_not_found: { status: 404, message: '구독 정보를 찾을 수 없습니다.' },
      ga_not_found: { status: 404, message: 'GA를 찾을 수 없습니다.' },
      user_not_found: { status: 404, message: '사용자를 찾을 수 없습니다.' },
      invalid_plan_code: { status: 400, message: '요금제 코드는 영문 소문자, 숫자, 밑줄(_)만 사용할 수 있습니다.' },
      duplicate_plan_code: { status: 409, message: '이미 사용 중인 요금제 코드입니다.' },
      invalid_plan_name: { status: 400, message: '요금제명을 입력해 주세요.' },
      invalid_supply_amount: { status: 400, message: '공급가는 1원 이상이어야 합니다.' },
      invalid_total_amount: { status: 400, message: '최종 결제금액(VAT 포함)은 1원 이상의 정수여야 합니다.' },
    invalid_referral_discount_per_user: { status: 400, message: '추천 1명당 할인금액은 0원 이상의 정수여야 합니다.' },
      inactive_billing_plan: { status: 400, message: '비활성 요금제는 선택할 수 없습니다.' },
      plan_not_found: { status: 404, message: '요금제를 찾을 수 없습니다.' },
      billing_plan_in_use: {
        status: 409,
        message: '사용 또는 결제 이력이 있는 요금제는 삭제할 수 없습니다. 비활성화해 주세요.',
      },
      billing_plan_system_default: { status: 409, message: '시스템 기본 요금제는 삭제할 수 없습니다.' },
      billing_plan_system_default_active: { status: 409, message: '보험 CRM 기본 요금제는 항상 활성 상태로 유지해야 합니다.' },
      invalid_plan_cycle: { status: 400, message: '요금제 주기는 monthly 또는 yearly만 가능합니다.' },
      invalid_base_usage_months: { status: 400, message: '기본 이용 개월 수는 1 이상의 정수여야 합니다.' },
      invalid_bonus_usage_months: { status: 400, message: '무료(보너스) 개월 수는 0 이상의 정수여야 합니다.' },
    })
    const mapped = table[code]
    if (mapped) {
      res.status(mapped.status).json({ message: mapped.message })
      return true
    }
    return false
  }

  apiRouter.get('/billing/settings', requireAuth, requireBillingSubject, async (req, res) => {
    try {
      const settings = await getPaymentSettingsPublicWithClientKey(pool)
      res.json({
        provider: settings.provider,
        mode: settings.mode,
        clientKey: settings.clientKey,
        isEnabled: settings.isEnabled,
        isVirtualMode: settings.mode === 'virtual',
      })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/billing/me', requireAuth, requireBillingSubject, async (req, res) => {
    try {
      const userId = String(req.user?.id ?? '').trim()
      const me = await getBillingMe(pool, userId)
      res.json({
        ...me,
        refundPolicyNotice: REFUND_POLICY_NOTICE,
      })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/billing/invoices', requireAuth, requireBillingSubject, async (req, res) => {
    try {
      const userId = String(req.user?.id ?? '').trim()
      const invoices = await listInvoicesForUser(pool, userId)
      res.json({ invoices })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/billing/invoices', requireAuth, requireBillingSubject, async (req, res) => {
    try {
      const userId = String(req.user?.id ?? '').trim()
      const planCode = typeof req.body?.planCode === 'string' ? req.body.planCode.trim() : undefined
      const result = await createPendingInvoice(pool, userId, { planCode: planCode || undefined })
      res.status(201).json(result)
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/billing/invoices/:id/mock-pay', requireAuth, requireBillingSubject, async (req, res) => {
    const client = await pool.connect()
    try {
      const invoiceId = Number(req.params.id)
      if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
        res.status(400).json({ message: '잘못된 결제 요청입니다.' })
        return
      }
      const userId = String(req.user?.id ?? '').trim()
      const owner = await pool.query(`SELECT user_id FROM payment_invoices WHERE id = $1 LIMIT 1`, [invoiceId])
      if (!owner.rows[0] || String(owner.rows[0].user_id) !== userId) {
        res.status(404).json({ message: '결제 요청을 찾을 수 없습니다.' })
        return
      }
      await client.query('BEGIN')
      const result = await completeMockPayment(client, invoiceId, userId)
      await client.query('COMMIT')
      res.json({ ok: true, result })
    } catch (e) {
      try {
        await client.query('ROLLBACK')
      } catch {
        /* */
      }
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    } finally {
      client.release()
    }
  })

  apiRouter.get('/admin/billing/plans', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const activeOnly = String(req.query?.activeOnly ?? req.query?.active_only ?? '') === 'true'
      const plans = await listBillingPlansAdmin(pool, { activeOnly })
      res.json({ plans })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/admin/billing/plans', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const plan = await createBillingPlanAdmin(pool, req.body ?? {})
      res.status(201).json({ plan })
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/admin/billing/plans/:code', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const code = String(req.params.code ?? '').trim()
      if (!code) {
        res.status(400).json({ message: '요금제 코드가 필요합니다.' })
        return
      }
      const plan = await updateBillingPlanAdmin(pool, code, req.body ?? {})
      res.json({ plan })
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.delete('/admin/billing/plans/:code', requireAuth, requireSuperAdmin, async (req, res) => {
    const client = await pool.connect()
    try {
      const code = String(req.params.code ?? '').trim()
      if (!code) {
        res.status(400).json({ message: '요금제 코드가 필요합니다.' })
        return
      }
      await client.query('BEGIN')
      const result = await deleteBillingPlanAdmin(client, code)
      await client.query('COMMIT')
      res.json(result)
    } catch (e) {
      try {
        await client.query('ROLLBACK')
      } catch {
        /* */
      }
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    } finally {
      client.release()
    }
  })

  apiRouter.patch('/admin/billing/plans/:code/status', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const code = String(req.params.code ?? '').trim()
      const isActive = req.body?.isActive ?? req.body?.is_active
      if (!code || typeof isActive !== 'boolean') {
        res.status(400).json({ message: '요금제 코드와 활성 상태가 필요합니다.' })
        return
      }
      const result = await setBillingPlanActiveAdmin(pool, code, isActive)
      res.json(result)
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/admin/billing/ga-plans', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const gaPlans = await listGaBillingPlansAdmin(pool)
      res.json({ gaPlans })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/admin/billing/ga-plans/:gaId', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const gaId = Number(req.params.gaId)
      if (!Number.isFinite(gaId) || gaId <= 0) {
        res.status(400).json({ message: 'GA를 확인해 주세요.' })
        return
      }
      const body = req.body ?? {}
      const hasYearly =
        Object.prototype.hasOwnProperty.call(body, 'yearlyPlanCode')
        || Object.prototype.hasOwnProperty.call(body, 'yearly_plan_code')
      const hasMonthly =
        Object.prototype.hasOwnProperty.call(body, 'monthlyPlanCode')
        || Object.prototype.hasOwnProperty.call(body, 'monthly_plan_code')
        || Object.prototype.hasOwnProperty.call(body, 'planCode')
        || Object.prototype.hasOwnProperty.call(body, 'plan_code')
      if (hasYearly || hasMonthly) {
        const updated = await updateGaBillingPlanAssignment(pool, gaId, body)
        res.json(updated)
        return
      }
      const rawPlanCode = body.planCode ?? body.plan_code
      const planCode = rawPlanCode == null ? '' : String(rawPlanCode).trim()
      const updated = await updateGaDefaultBillingPlan(pool, gaId, planCode)
      res.json(updated)
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/billing/ga-plans/me', requireAuth, requireBillingSubject, async (req, res) => {
    try {
      const userId = String(req.user?.id ?? '').trim()
      const plans = await getGaBillingPlansForUser(pool, userId)
      res.json({ plans })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/admin/billing/users', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const users = await listBillingUsersAdmin(pool)
      res.json({ users })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/admin/billing/users/:userId/plan', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const userId = String(req.params.userId ?? '').trim()
      if (!userId) {
        res.status(400).json({ message: '사용자 ID가 필요합니다.' })
        return
      }
      const rawPlan = req.body?.planCode ?? req.body?.plan_code
      const planCode =
        rawPlan == null || String(rawPlan).trim() === '' ? null : String(rawPlan).trim()
      const updated = await updateUserBillingPlanOverride(pool, userId, planCode)
      res.json(updated)
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/admin/billing/referral-policy', requireAuth, requireSuperAdmin, async (_req, res) => {
    res.json({
      baseMonthlySupplyAmount: BASE_MONTHLY_PRICE,
      // 표시용: 신규 요금제 기본값. 실제 할인액은 요금제별 설정(referral_discount_unit_supply_amount).
      referrerDiscountPerActiveReferral: DEFAULT_REFERRAL_DISCOUNT_PER_USER,
      refereeFirstMonthDiscountAmount: 0,
      maxReferrerDiscountCount: MAX_REFERRER_DISCOUNT_COUNT,
      notes: [
        '1. 추천 할인은 추천한 사람에게만 적용됩니다.',
        '2. 추천받은 가입자에게는 자동 할인이 제공되지 않습니다.',
        '3. 추천받은 가입자는 결제 단계에서 별도 무료/할인 코드를 입력할 수 있습니다.',
        '4. 추천받은 사용자가 active_paid 상태일 때만 추천 할인 카운트에 포함됩니다.',
        '5. 무료 이용 중, 결제 대기, 미납, 해지 사용자는 추천 할인 대상에 포함되지 않습니다.',
        '6. 할인은 현재 요금제 공급가를 초과할 수 없으며, 초과분은 환급 또는 이월되지 않습니다.',
      ],
    })
  })

  apiRouter.get('/admin/billing/settings', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const settings = await getPaymentSettingsAdmin(pool)
      res.json(settings)
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/admin/billing/settings', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const actorUserId = String(req.user?.id ?? '').trim() || null
      const settings = await updatePaymentSettings(pool, req.body ?? {}, actorUserId)
      res.json(settings)
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/admin/billing/subscriptions', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const subscriptions = await listBillingSubscriptionsAdmin(pool)
      res.json({ subscriptions })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.patch('/admin/billing/subscriptions/:id/status', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id)
      const status = String(req.body?.status ?? '').trim().toLowerCase()
      if (!Number.isFinite(id) || id <= 0 || !status) {
        res.status(400).json({ message: '잘못된 요청입니다.' })
        return
      }
      const updated = await updateBillingSubscriptionStatusAdmin(pool, id, status)
      res.json(updated)
    } catch (e) {
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    }
  })

  apiRouter.get('/admin/billing/invoices', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const userId = String(req.query?.userId ?? req.query?.user_id ?? '').trim()
      const invoices = await listInvoicesAdmin(pool, { userId: userId || undefined })
      res.json({ invoices })
    } catch (e) {
      handleDbError(e, req, res)
    }
  })

  apiRouter.post('/admin/billing/invoices/:id/mock-pay', requireAuth, requireSuperAdmin, async (req, res) => {
    const client = await pool.connect()
    try {
      const invoiceId = Number(req.params.id)
      if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
        res.status(400).json({ message: '잘못된 결제 요청입니다.' })
        return
      }
      const actorUserId = String(req.user?.id ?? '').trim()
      await client.query('BEGIN')
      const result = await completeMockPayment(client, invoiceId, actorUserId)
      await client.query('COMMIT')
      res.json({ ok: true, result })
    } catch (e) {
      try {
        await client.query('ROLLBACK')
      } catch {
        /* */
      }
      if (mapBillingError(e, res)) return
      handleDbError(e, req, res)
    } finally {
      client.release()
    }
  })
}
