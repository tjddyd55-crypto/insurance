import { formatKstDate } from '../../shared/dateTimeKst.js'
import { validateGeneratedSmsBody } from './smsAiRecurringContentPolicy.js'
import { executeAiRecurringSendPhase } from './smsAiRecurringExecutionService.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { isSmsRealSendEnabled } from './smsModuleConfig.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {number} occurrenceId
 * @param {{ messageBody: string; realSend?: boolean; length?: string }} options
 */
export async function approveAndSendAiRecurringOccurrence(executor, scope, occurrenceId, options) {
  const messageBody = String(options.messageBody ?? '').trim()
  if (!messageBody) {
    const err = new Error('sms_ai_recurring_approve_invalid')
    err.status = 400
    err.publicMessage = '승인 발송 본문이 비어 있습니다.'
    throw err
  }

  const validated = validateGeneratedSmsBody(messageBody, options.length ?? 'normal')
  if (!validated.ok) {
    const err = new Error('sms_ai_recurring_body_invalid')
    err.status = 400
    err.publicMessage = validated.message ?? '문자 본문이 정책을 통과하지 못했습니다.'
    throw err
  }

  const claim = await systemQuery(
    executor,
    `
    UPDATE sms_ai_recurring_occurrences o
    SET approval_status = 'SENDING', updated_at = NOW()
    FROM sms_automation_rules r
    WHERE o.id = $1
      AND o.tenant_id = $2
      AND o.user_id = $3
      AND o.rule_id = r.id
      AND r.tenant_id = $2
      AND r.user_id = $3
      AND o.approval_status = 'PENDING_APPROVAL'
    RETURNING o.*, r.rule_name, r.send_time, r.ai_recurring_config
    `,
    [occurrenceId, scope.tenantId, scope.userId],
  )
  if (!claim.rowCount) {
    const err = new Error('sms_ai_recurring_approve_conflict')
    err.status = 409
    err.publicMessage = '승인 대기 상태가 아니거나 이미 처리 중입니다.'
    throw err
  }

  const row = claim.rows[0]
  const rule = {
    id: Number(row.rule_id),
    ruleName: row.rule_name,
    sendTime: String(row.send_time).slice(0, 5),
    aiRecurring: row.ai_recurring_config,
  }
  const lockDate = formatKstDate(row.scheduled_at)

  try {
    const data = await executeAiRecurringSendPhase(executor, scope, rule, rule.aiRecurring, {
      occurrenceId,
      templateBody: validated.body,
      scheduledAt: new Date(row.scheduled_at).toISOString(),
      triggerInstanceKey: row.trigger_instance_key,
      lockDate,
      runType: 'MANUAL',
      realSend: options.realSend === true,
    })
    await systemQuery(
      executor,
      `
      UPDATE sms_ai_recurring_occurrences
      SET approval_status = 'APPROVED',
          message_body = $2,
          updated_at = NOW()
      WHERE id = $1
      `,
      [occurrenceId, validated.body],
    )
    return { ...data, simulatedSend: !options.realSend || !isSmsRealSendEnabled() }
  } catch (e) {
    await systemQuery(
      executor,
      `
      UPDATE sms_ai_recurring_occurrences
      SET approval_status = 'PENDING_APPROVAL',
          failure_reason = $2,
          updated_at = NOW()
      WHERE id = $1
      `,
      [occurrenceId, String(e?.publicMessage ?? e?.message ?? 'approve_send_failed')],
    )
    throw e
  }
}