/**
 * 고객 대상 마케팅·광고성 문자 발송 가능 여부 (SSOT).
 *
 * 적용 대상: 단체/캠페인/예약/그룹/AI 그룹/자동문자 등 고객에게 가는 마케팅 SMS.
 * 비적용(기존 정책 유지): 인증·OTP, 필수 서비스 안내, 설계사 내부 알림 등 비마케팅 단건(info).
 *
 * 수신거부는 두 갈래다.
 * - sms_opt_outs: 번호 직접 입력·080 수신거부 목록 (고객 레코드 없어도 적용)
 * - customers.sms_opt_out: CRM 고객 카드 「고객 수신거부」
 */
import { systemQuery } from '../utils/dbSafeQuery.js'
import { isCustomerSmsOptOut } from './smsAutomationTargetFilter.js'
import { isValidKoreanMobilePhone, normalizeSmsPhone } from './smsPhone.js'

export const MARKETING_SKIP = {
  NO_PHONE: 'no_phone',
  INVALID_PHONE: 'invalid_phone',
  CUSTOMER_SMS_OPT_OUT: 'customer_sms_opt_out',
  OPT_OUT: 'opt_out',
}

/**
 * @param {{
 *   phone?: unknown;
 *   customer?: { sms_opt_out?: unknown; smsOptOut?: unknown } | null;
 *   optOutPhoneSet?: Set<string> | null;
 * }} input
 */
export function evaluateMarketingSmsRecipientSkip(input) {
  const phone = normalizeSmsPhone(input.phone)
  if (!phone) {
    return { sendable: false, skipReason: MARKETING_SKIP.NO_PHONE, phone: '' }
  }
  if (!isValidKoreanMobilePhone(phone)) {
    return { sendable: false, skipReason: MARKETING_SKIP.INVALID_PHONE, phone }
  }
  if (isCustomerSmsOptOut(input.customer)) {
    return { sendable: false, skipReason: MARKETING_SKIP.CUSTOMER_SMS_OPT_OUT, phone }
  }
  if (input.optOutPhoneSet?.has(phone)) {
    return { sendable: false, skipReason: MARKETING_SKIP.OPT_OUT, phone }
  }
  return { sendable: true, skipReason: null, phone }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number[]} customerIds
 * @returns {Promise<Map<number, boolean>>}
 */
export async function loadCustomerSmsOptOutMap(executor, scope, customerIds) {
  const ids = [...new Set(customerIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
  const map = new Map()
  if (!ids.length) {
    return map
  }
  const r = await systemQuery(
    executor,
    `
    SELECT c.id, c.sms_opt_out
    FROM customers c
    INNER JOIN users u ON u.id = c.user_id
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id
    WHERE c.user_id = $1
      AND t.id = $2
      AND c.id = ANY($3::int[])
      AND c.deleted_at IS NULL
    `,
    [scope.userId, scope.tenantId, ids],
  )
  for (const row of r.rows) {
    map.set(Number(row.id), row.sms_opt_out === true)
  }
  return map
}

/**
 * 발송 직전 단건 재검사 (예약 생성 후 수신거부 반영).
 *
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {{ phone: string; customerId?: number | null; optOutPhoneSet: Set<string> }} input
 */
export async function resolveMarketingSmsSkipAtSend(executor, scope, input) {
  let customer = null
  if (input.customerId != null) {
    const map = await loadCustomerSmsOptOutMap(executor, scope, [Number(input.customerId)])
    const opted = map.get(Number(input.customerId))
    if (opted != null) {
      customer = { sms_opt_out: opted }
    }
  }
  return evaluateMarketingSmsRecipientSkip({
    phone: input.phone,
    customer,
    optOutPhoneSet: input.optOutPhoneSet,
  })
}