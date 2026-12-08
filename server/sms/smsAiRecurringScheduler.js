import { getKstDateString } from '../../shared/dateTimeKst.js'
import { isSmsAiRecurringEnabled, isSmsRealSendEnabled } from './smsModuleConfig.js'
import { getKstTimeHHmm } from './smsAutomationScheduler.js'
import { buildSeoulScheduledIso, isAiRecurringDueNow } from './smsAiRecurringSchedule.js'
import { runAiRecurringRuleOccurrence } from './smsAiRecurringExecutionService.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

export async function findActiveAiRecurringRules(executor, sendTime) {
  const r = await systemQuery(
    executor,
    `
    SELECT id, tenant_id, user_id, ga_id, send_time, ai_recurring_config,
           created_at, config_updated_at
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
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    configUpdatedAt: row.config_updated_at
      ? new Date(row.config_updated_at).toISOString()
      : row.created_at
        ? new Date(row.created_at).toISOString()
        : null,
  }))
}

/**
 * @param {string} currentHhmm
 * @returns {string[]}
 */
export function listCatchUpSendTimes(currentHhmm) {
  const [h, m] = String(currentHhmm).split(':').map((v) => Number(v))
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return []
  }
  const currentMins = h * 60 + m
  const times = new Set()
  for (let back = 1; back <= 60; back += 1) {
    const mins = currentMins - back
    if (mins < 0) {
      break
    }
    const hh = String(Math.floor(mins / 60)).padStart(2, '0')
    const mm = String(mins % 60).padStart(2, '0')
    times.add(`${hh}:${mm}`)
  }
  return [...times]
}

export async function findActiveAiRecurringRulesForSendTimes(executor, sendTimes) {
  if (!sendTimes.length) {
    return []
  }
  const r = await systemQuery(
    executor,
    `
    SELECT id, tenant_id, user_id, ga_id, send_time, ai_recurring_config,
           created_at, config_updated_at
    FROM sms_automation_rules
    WHERE deleted_at IS NULL
      AND is_active = true
      AND trigger_type = 'AI_RECURRING'
      AND send_time = ANY($1::text[])
    ORDER BY send_time ASC, id ASC
    `,
    [sendTimes],
  )
  return r.rows.map((row) => ({
    ruleId: Number(row.id),
    tenantId: Number(row.tenant_id),
    userId: String(row.user_id),
    gaId: row.ga_id != null ? Number(row.ga_id) : null,
    sendTime: String(row.send_time).slice(0, 5),
    config: row.ai_recurring_config ?? {},
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    configUpdatedAt: row.config_updated_at
      ? new Date(row.config_updated_at).toISOString()
      : row.created_at
        ? new Date(row.created_at).toISOString()
        : null,
  }))
}

/**
 * @param {string | Date | null | undefined} configEditAtIso
 * @param {string} scheduledAtIso
 */
export function isCatchUpAllowedForConfigEdit(configEditAtIso, scheduledAtIso) {
  if (!configEditAtIso || !scheduledAtIso) {
    return true
  }
  return new Date(configEditAtIso).getTime() < new Date(scheduledAtIso).getTime()
}

async function occurrenceExistsForScheduledAt(executor, ruleId, scheduledAt) {
  const r = await systemQuery(
    executor,
    `
    SELECT id
    FROM sms_ai_recurring_occurrences
    WHERE rule_id = $1 AND scheduled_at = $2::timestamptz
    LIMIT 1
    `,
    [ruleId, scheduledAt],
  )
  return r.rowCount > 0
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
  const currentRules = await findActiveAiRecurringRules(executor, sendTime)
  const catchUpTimes = listCatchUpSendTimes(sendTime)
  const catchUpRules = await findActiveAiRecurringRulesForSendTimes(executor, catchUpTimes)

  const seenRuleTime = new Set()
  const queued = []
  for (const rule of [...currentRules, ...catchUpRules]) {
    const key = `${rule.ruleId}:${rule.sendTime}`
    if (seenRuleTime.has(key)) {
      continue
    }
    seenRuleTime.add(key)
    queued.push(rule)
  }

  const results = []

  for (const rule of queued) {
    const due = isAiRecurringDueNow(rule.config, today, rule.sendTime)
    if (!due.due) {
      results.push({ ruleId: rule.ruleId, skipped: true, reason: 'not_due' })
      continue
    }
    const exists = await occurrenceExistsForScheduledAt(executor, rule.ruleId, due.scheduledAt)
    if (exists) {
      results.push({ ruleId: rule.ruleId, skipped: true, reason: 'occurrence_exists', catchUp: rule.sendTime !== sendTime })
      continue
    }
    const isCatchUp = rule.sendTime !== sendTime
    if (
      isCatchUp &&
      !isCatchUpAllowedForConfigEdit(rule.configUpdatedAt ?? rule.createdAt, due.scheduledAt)
    ) {
      results.push({
        ruleId: rule.ruleId,
        skipped: true,
        reason: 'catch_up_after_config_edit',
        catchUp: true,
      })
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
      results.push({
        ruleId: rule.ruleId,
        skipped: Boolean(result.skipped),
        catchUp: rule.sendTime !== sendTime,
        result,
      })
    } catch (e) {
      results.push({
        ruleId: rule.ruleId,
        skipped: false,
        catchUp: rule.sendTime !== sendTime,
        error: String(e?.publicMessage ?? e?.message ?? 'ai_recurring_failed'),
      })
    }
  }

  return {
    enabled: true,
    today,
    sendTime,
    checked: queued.length,
    results,
  }
}