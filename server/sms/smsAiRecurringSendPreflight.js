import { resolveMessageType } from './smsMessageUtils.js'
import { parseSmsRemainCounts } from './smsBalanceFormat.js'
import { isSmsRealSendEnabled } from './smsModuleConfig.js'
import { resolveSmsProvider } from './smsProviderFactory.js'
import { loadDecryptedAligoCredentials, getSmsSettings } from './smsSettingsService.js'
import { isSmsSenderVerifiedForSend, loadActiveSmsProviderAccount } from './smsScope.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

const PROMO_HINT = /(?:할인|이벤트|특가|한정|무료\s*체험|프로모션)/i

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number} senderNumberId
 */
export async function resolveVerifiedSenderForRule(executor, scope, senderNumberId) {
  const id = Number(senderNumberId)
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, code: 'sender_missing', message: '발신번호를 선택해 주세요.' }
  }
  const r = await systemQuery(
    executor,
    `
    SELECT id, sender_number, status
    FROM sms_sender_numbers
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3
    LIMIT 1
    `,
    [id, scope.tenantId, scope.userId],
  )
  const row = r.rows[0]
  if (!row) {
    return { ok: false, code: 'sender_not_registered', message: '등록되지 않은 발신번호입니다.' }
  }
  if (!isSmsSenderVerifiedForSend(row.status)) {
    return { ok: false, code: 'sender_not_verified', message: '검증된 발신번호만 사용할 수 있습니다.' }
  }
  return { ok: true, senderNumber: String(row.sender_number), senderNumberId: id }
}

/**
 * @param {{
 *   executor: import('pg').Pool | import('pg').PoolClient;
 *   scope: { tenantId: number; userId: string };
 *   runMode: string;
 *   sendableCount: number;
 *   messageBody: string;
 *   senderNumberId: number;
 *   getBalance?: (input: object) => Promise<{ success: boolean; raw?: unknown; errorMessage?: string }>;
 *   loadCredentials?: typeof loadDecryptedAligoCredentials;
 * }} input
 */
export async function assertAiRecurringSendPreflight(input) {
  const sender = await resolveVerifiedSenderForRule(input.executor, input.scope, input.senderNumberId)
  if (!sender.ok) {
    return sender
  }

  const body = String(input.messageBody ?? '')
  if (PROMO_HINT.test(body)) {
    const settings = await getSmsSettings(input.executor, input.scope)
    if (!String(settings.adDisplayName ?? '').trim()) {
      return {
        ok: false,
        code: 'ad_compliance_unknown',
        message: '광고성으로 보이는 문구가 있으나 광고 표시명이 없어 자동발송할 수 없습니다.',
      }
    }
  }

  if (input.runMode !== 'REAL_SEND' || !isSmsRealSendEnabled()) {
    return {
      ok: true,
      senderNumber: sender.senderNumber,
      messageType: resolveMessageType(body),
      estimatedUnits: input.sendableCount,
    }
  }

  const account = await loadActiveSmsProviderAccount(input.executor, input.scope)
  if (!account) {
    return {
      ok: false,
      code: 'aligo_not_configured',
      message: '알리고 연동이 설정되지 않았습니다.',
    }
  }

  const loadCredentials = input.loadCredentials ?? loadDecryptedAligoCredentials
  const creds = await loadCredentials(input.executor, input.scope)
  const provider = resolveSmsProvider()
  const getBalance = input.getBalance ?? ((p) => provider.getBalance(p))
  const balance = await getBalance({
    providerUserId: creds.providerUserId,
    apiKey: creds.apiKey,
  })
  if (!balance.success) {
    return {
      ok: false,
      code: 'balance_check_failed',
      message: String(balance.errorMessage ?? '문자 잔액 조회에 실패했습니다.'),
    }
  }

  const counts = parseSmsRemainCounts(balance.raw)
  const messageType = resolveMessageType(body)
  const need = Math.max(0, Number(input.sendableCount) || 0)
  const remain = messageType === 'LMS' ? counts.lms ?? 0 : counts.sms ?? 0
  if (need > remain) {
    return {
      ok: false,
      code: 'insufficient_balance',
      message: `문자 잔액이 부족합니다. (${messageType} 필요 ${need}건 / 잔여 ${remain}건)`,
    }
  }

  return {
    ok: true,
    senderNumber: sender.senderNumber,
    messageType,
    estimatedUnits: need,
    balanceRemain: remain,
  }
}