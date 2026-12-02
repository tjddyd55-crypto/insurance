import { getKstDateString } from '../../shared/dateTimeKst.js'
import { isSmsAiRecurringEnabled, isSmsRealSendEnabled } from './smsModuleConfig.js'
import { getKstTimeHHmm } from './smsAutomationScheduler.js'
import { isAiRecurringDueNow } from './smsAiRecurringSchedule.js'
import { runAiRecurringRuleOccurrence } from './smsAiRecurringExecutionService.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

export async function findActiveAiRecurringRules(executor, sendTime) {
  const r = await systemQuery(
    executor,
    `
    SELECT id, tenant_id, user_id, ga_id, send_time, ai_recurring_config
    FROM sms_automation_rules
    WHERE deleted_at IS NULL
      AND is_active = true
      AND trigger_type = 'AI_RECURRING'
      AND send_time = $1
    ORDER BY id ASC
    `,
    [sendTime],
  )
  return r.rows.map((row) => ({
    ruleId: Number(row.id),
    tenantId: Number(row.tenant_id),
    userId: String(row.user_id),
    gaId: row.ga_id != null ? Number(row.ga_id) : null,
    sendTime: String(row.send_time).slice(0, 5),
    config: row.ai_recurring_config ?? {},
  }))
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 */
export async function runDueAiRecurringRulesOnce(executor) {
  if (!isSmsAiRecurringEnabled()) {
    return { enabled: false, results: [] }
  }
  const today = getKstDateString()
  const sendTime = getKstTimeHHmm()
  const rules = await findActiveAiRecurringRules(executor, sendTime)
  const results = []

  for (const rule of rules) {
    const due = isAiRecurringDueNow(rule.config, today, rule.sendTime)
    if (!due.due) {
      results.push({ ruleId: rule.ruleId, skipped: true, reason: 'not_due' })
      continue
    }
    try {
      const result = await runAiRecurringRuleOccurrence(
        executor,
        { tenantId: rule.tenantId, userId: rule.userId, gaId: rule.gaId },
        rule.ruleId,
        {
          scheduledAt: due.scheduledAt,
          runType: 'SCHEDULED',
          realSend: isSmsRealSendEnabled(),
        },
      )
      results.push({ ruleId: rule.ruleId, skipped: Boolean(result.skipped), result })
    } catch (e) {
      results.push({
        ruleId: rule.ruleId,
        skipped: false,
        error: String(e?.publicMessage ?? e?.message ?? 'ai_recurring_failed'),
      })
    }
  }

  return { enabled: true, today, sendTime, checked: rules.length, results }
}