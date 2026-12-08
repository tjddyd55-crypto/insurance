import { getKstDateString } from '../../shared/dateTimeKst.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { computeNextAiRecurringScheduledAt } from './smsAiRecurringSchedule.js'
import {
  mapAiRecurringRuleRowToApi,
  mergeAiRecurringConfigPreservingPin,
  normalizeAiRecurringConfig,
  stripClientSuppliedNextOccurrenceBody,
} from './smsAiRecurringConfig.js'
import { assertSmsRecipientGroupForRecurringTarget } from './smsRecipientGroupService.js'

async function loadRule(executor, scope, ruleId) {
  const r = await systemQuery(
    executor,
    `
    SELECT *
    FROM sms_automation_rules
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND deleted_at IS NULL
    LIMIT 1
    `,
    [ruleId, scope.tenantId, scope.userId],
  )
  return r.rows[0] ?? null
}

function computeAndPersistNextSchedule(config) {
  const today = getKstDateString()
  const nextIso = computeNextAiRecurringScheduledAt(
    {
      scheduleType: config.scheduleType,
      sendTime: config.sendTime,
      weekdays: config.weekdays,
      monthDay: config.monthDay,
      intervalN: config.intervalN,
      anchorStartDate: config.anchorStartDate,
      startDate: config.startDate,
      endDate: config.endDate,
    },
    today,
  )
  return nextIso
}

export async function listAiRecurringRules(executor, scope) {
  const r = await systemQuery(
    executor,
    `
    SELECT *
    FROM sms_automation_rules
    WHERE tenant_id = $1 AND user_id = $2 AND deleted_at IS NULL AND trigger_type = 'AI_RECURRING'
    ORDER BY updated_at DESC, id DESC
    `,
    [scope.tenantId, scope.userId],
  )
  return r.rows.map(mapAiRecurringRuleRowToApi)
}

async function validateRecurringConfigGroups(executor, scope, config) {
  const targetType = String(config.targetType ?? '').toLowerCase()
  if (targetType === 'manual_group' || targetType === 'ai_group') {
    await assertSmsRecipientGroupForRecurringTarget(executor, scope, targetType, config.groupId)
  }
}

export async function createAiRecurringRule(executor, scope, input) {
  const config = normalizeAiRecurringConfig(
    stripClientSuppliedNextOccurrenceBody(input.aiRecurring ?? input),
  )
  await validateRecurringConfigGroups(executor, scope, config)
  const ruleName = String(input.ruleName ?? input.rule_name ?? '').trim()
  if (!ruleName) {
    const err = new Error('sms_ai_recurring_name_required')
    err.status = 400
    err.publicMessage = '자동발송 이름을 입력해 주세요.'
    throw err
  }
  const gaId = scope.gaId != null && Number.isInteger(scope.gaId) && scope.gaId > 0 ? scope.gaId : null
  const nextScheduledAt = computeAndPersistNextSchedule(config)

  const ins = await systemQuery(
    executor,
    `
    INSERT INTO sms_automation_rules (
      tenant_id, user_id, ga_id,
      rule_name, trigger_type, send_time, message_body, is_active,
      day_offset, ai_recurring_config, next_scheduled_at, config_updated_at
    )
    VALUES ($1,$2,$3,$4,'AI_RECURRING',$5,$6,$7,0,$8::jsonb,$9,NOW())
    RETURNING *
    `,
    [
      scope.tenantId,
      scope.userId,
      gaId,
      ruleName,
      config.sendTime,
      '{고객명}',
      input.isActive !== false,
      JSON.stringify(config),
      nextScheduledAt,
    ],
  )
  return mapAiRecurringRuleRowToApi(ins.rows[0])
}

export async function updateAiRecurringRule(executor, scope, ruleId, input) {
  const existing = await loadRule(executor, scope, ruleId)
  if (!existing || existing.trigger_type !== 'AI_RECURRING') {
    const err = new Error('sms_ai_recurring_rule_not_found')
    err.status = 404
    err.publicMessage = 'AI 정기 자동문자 규칙을 찾을 수 없습니다.'
    throw err
  }
  const prevStored =
    existing.ai_recurring_config && typeof existing.ai_recurring_config === 'object'
      ? existing.ai_recurring_config
      : {}
  const patch = stripClientSuppliedNextOccurrenceBody(input.aiRecurring ?? input)
  const normalizedConfig = normalizeAiRecurringConfig({
    ...prevStored,
    ...patch,
  })
  const mergedConfig = mergeAiRecurringConfigPreservingPin(prevStored, normalizedConfig)
  await validateRecurringConfigGroups(executor, scope, mergedConfig)
  const ruleName = String(input.ruleName ?? input.rule_name ?? existing.rule_name).trim()
  const nextScheduledAt = computeAndPersistNextSchedule(mergedConfig)

  const upd = await systemQuery(
    executor,
    `
    UPDATE sms_automation_rules
    SET rule_name = $1,
        send_time = $2,
        is_active = $3,
        ai_recurring_config = $4::jsonb,
        next_scheduled_at = $5,
        config_updated_at = NOW(),
        updated_at = NOW()
    WHERE id = $6 AND tenant_id = $7 AND user_id = $8 AND deleted_at IS NULL
    RETURNING *
    `,
    [
      ruleName,
      mergedConfig.sendTime,
      Object.prototype.hasOwnProperty.call(input, 'isActive') ? input.isActive !== false : existing.is_active !== false,
      JSON.stringify(mergedConfig),
      nextScheduledAt,
      ruleId,
      scope.tenantId,
      scope.userId,
    ],
  )
  return mapAiRecurringRuleRowToApi(upd.rows[0])
}

export async function deleteAiRecurringRule(executor, scope, ruleId) {
  const existing = await loadRule(executor, scope, ruleId)
  if (!existing || existing.trigger_type !== 'AI_RECURRING') {
    const err = new Error('sms_ai_recurring_rule_not_found')
    err.status = 404
    err.publicMessage = 'AI 정기 자동문자 규칙을 찾을 수 없습니다.'
    throw err
  }
  await systemQuery(
    executor,
    `
    UPDATE sms_automation_rules
    SET deleted_at = NOW(), updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3
    `,
    [ruleId, scope.tenantId, scope.userId],
  )
  return { id: ruleId, deleted: true }
}

/**
 * @param {{ includeInternal?: boolean }} [options] — includeInternal: full stored aiRecurring (nextOccurrenceBody) for server execution
 */
export async function getAiRecurringRuleById(executor, scope, ruleId, options = {}) {
  const row = await loadRule(executor, scope, ruleId)
  if (!row || row.trigger_type !== 'AI_RECURRING') {
    return null
  }
  return mapAiRecurringRuleRowToApi(row, options)
}