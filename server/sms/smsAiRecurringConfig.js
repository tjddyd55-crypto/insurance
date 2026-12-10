import { systemQuery } from '../utils/dbSafeQuery.js'

const SCHEDULE_TYPES = new Set(['daily', 'weekly', 'biweekly', 'monthly', 'every_n_days', 'every_n_weeks'])
const SEND_MODES = new Set(['auto', 'confirm'])
const GENERATION_MODES = new Set(['keyword', 'reference', 'mixed'])
const KEYWORD_MODES = new Set(['rotate', 'combine'])
const TARGET_TYPES = new Set(['manual_group', 'ai_group', 'all_sendable'])

/**
 * 클라이언트가 PATCH/POST로 고정 본문을 주입하지 못하도록 제거한다.
 * @param {unknown} raw
 */
export function stripClientSuppliedNextOccurrenceBody(raw) {
  if (!raw || typeof raw !== 'object') {
    return raw
  }
  const { nextOccurrenceBody: _drop, ...rest } = raw
  return rest
}

/**
 * 고정 본문 유지/폐기 판단용 — 키워드 집합·대상·생성 관련 필드만 비교한다.
 * @param {Record<string, unknown>} config
 */
export function aiRecurringContentPinFingerprint(config) {
  const c = config && typeof config === 'object' ? config : {}
  const keywords = (c.keywords ?? [])
    .map((k) => String(k).trim())
    .filter(Boolean)
    .sort()
  const targetType = String(c.targetType ?? c.target_type ?? 'manual_group').toLowerCase()
  const groupId =
    targetType === 'all_sendable' ? null : Number(c.groupId ?? c.group_id ?? 0) || null
  return JSON.stringify({
    keywords,
    targetType,
    groupId,
    contractStatus: c.contractStatus ?? 'CONTRACTED',
    generationMode: String(c.generationMode ?? c.generation_mode ?? 'mixed').toLowerCase(),
    length: String(c.length ?? 'normal'),
    style: String(c.style ?? 'friendly'),
    extraInstructions: String(c.extraInstructions ?? c.extra_instructions ?? '').trim() || null,
  })
}

/**
 * @param {Record<string, unknown>} prevConfig
 * @param {Record<string, unknown>} normalizedConfig
 */
export function mergeAiRecurringConfigPreservingPin(prevConfig, normalizedConfig) {
  const prev = prevConfig && typeof prevConfig === 'object' ? prevConfig : {}
  const pin = prev.nextOccurrenceBody
  if (!pin || typeof pin !== 'object' || !String(pin.body ?? '').trim()) {
    return normalizedConfig
  }
  if (aiRecurringContentPinFingerprint(prev) !== aiRecurringContentPinFingerprint(normalizedConfig)) {
    return normalizedConfig
  }
  return { ...normalizedConfig, nextOccurrenceBody: pin }
}

/**
 * @param {Record<string, unknown>} config
 */
export function mapPinnedNextOccurrenceForApi(config) {
  const pin = config?.nextOccurrenceBody
  if (!pin || typeof pin !== 'object') {
    return null
  }
  const body = String(pin.body ?? '').trim()
  if (!body) {
    return null
  }
  const pinnedAt = pin.pinnedAt ? String(pin.pinnedAt) : null
  return {
    pinnedAt,
    bodyPreview: body.length > 60 ? body.slice(0, 60) : body,
  }
}

/**
 * @param {unknown} raw
 */
export function normalizeAiRecurringConfig(raw) {
  const input = stripClientSuppliedNextOccurrenceBody(raw && typeof raw === 'object' ? raw : {})
  const keywords = (input.keywords ?? input.keywordList ?? [])
    .map((k) => String(k).trim())
    .filter(Boolean)
  if (keywords.length === 0) {
    const err = new Error('sms_ai_recurring_keywords_required')
    err.status = 400
    err.publicMessage = '키워드를 최소 1개 이상 입력해 주세요.'
    throw err
  }

  const scheduleType = String(input.scheduleType ?? input.schedule_type ?? 'weekly').toLowerCase()
  if (!SCHEDULE_TYPES.has(scheduleType)) {
    const err = new Error('sms_ai_recurring_schedule_invalid')
    err.status = 400
    err.publicMessage = '유효한 발송 주기가 아닙니다.'
    throw err
  }

  const sendMode = String(input.sendMode ?? input.send_mode ?? 'confirm').toLowerCase()
  if (!SEND_MODES.has(sendMode)) {
    const err = new Error('sms_ai_recurring_send_mode_invalid')
    err.status = 400
    err.publicMessage = '유효한 발송 방식이 아닙니다.'
    throw err
  }

  const generationMode = String(input.generationMode ?? input.generation_mode ?? 'mixed').toLowerCase()
  if (!GENERATION_MODES.has(generationMode)) {
    const err = new Error('sms_ai_recurring_generation_mode_invalid')
    err.status = 400
    err.publicMessage = '유효한 생성 모드가 아닙니다.'
    throw err
  }

  const keywordMode = String(input.keywordMode ?? input.keyword_mode ?? 'combine').toLowerCase()
  if (!KEYWORD_MODES.has(keywordMode)) {
    const err = new Error('sms_ai_recurring_keyword_mode_invalid')
    err.status = 400
    err.publicMessage = '유효한 키워드 활용 방식이 아닙니다.'
    throw err
  }

  const targetType = String(input.targetType ?? input.target_type ?? 'manual_group').toLowerCase()
  if (!TARGET_TYPES.has(targetType)) {
    const err = new Error('sms_ai_recurring_target_invalid')
    err.status = 400
    err.publicMessage = '유효한 발송 대상 유형이 아닙니다.'
    throw err
  }

  const contractStatus = input.contractStatus ?? 'CONTRACTED'
  if (!['CONTRACTED', 'UNCONTRACTED', 'ALL'].includes(contractStatus)) {
    const err = new Error('sms_customer_contract_status_invalid')
    err.status = 400
    err.publicMessage = '고객 계약 구분이 올바르지 않습니다.'
    throw err
  }

  const groupId = Number(input.groupId ?? input.group_id ?? 0)
  if (targetType !== 'all_sendable' && (!Number.isInteger(groupId) || groupId <= 0)) {
    const err = new Error('sms_ai_recurring_group_required')
    err.status = 400
    err.publicMessage = '발송 대상 그룹을 선택해 주세요.'
    throw err
  }

  const startDate = String(input.startDate ?? input.start_date ?? '').trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const err = new Error('sms_ai_recurring_start_date_invalid')
    err.status = 400
    err.publicMessage = '시작일은 YYYY-MM-DD 형식이어야 합니다.'
    throw err
  }

  const endDateRaw = input.endDate ?? input.end_date ?? null
  const endDate = endDateRaw ? String(endDateRaw).trim().slice(0, 10) : null
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    const err = new Error('sms_ai_recurring_end_date_invalid')
    err.status = 400
    err.publicMessage = '종료일 형식이 올바르지 않습니다.'
    throw err
  }

  const senderNumberId = Number(input.senderNumberId ?? input.sender_number_id ?? 0)
  if (!Number.isInteger(senderNumberId) || senderNumberId <= 0) {
    const err = new Error('sms_ai_recurring_sender_required')
    err.status = 400
    err.publicMessage = '발신번호를 선택해 주세요.'
    throw err
  }

  const referencePeriodDays = Number(input.referencePeriodDays ?? input.reference_period_days ?? 30)
  const allowedPeriods = new Set([7, 14, 30, 90, null])
  const period = input.referencePeriodDays === 'all' || input.referencePeriodDays === null || input.reference_period_days === 'all' || input.reference_period_days === null ? null : referencePeriodDays
  if (!allowedPeriods.has(period)) {
    const err = new Error('sms_ai_recurring_reference_period_invalid')
    err.status = 400
    err.publicMessage = '참고 기간이 올바르지 않습니다.'
    throw err
  }

  return {
    keywords,
    keywordMode,
    style: String(input.style ?? 'friendly'),
    length: String(input.length ?? 'normal'),
    extraInstructions: String(input.extraInstructions ?? input.extra_instructions ?? '').trim() || null,
    scheduleType,
    sendTime: String(input.sendTime ?? input.send_time ?? '10:00').slice(0, 5),
    weekdays: Array.isArray(input.weekdays) ? input.weekdays.map(Number).filter((n) => n >= 1 && n <= 7) : [],
    monthDay: Number(input.monthDay ?? input.month_day ?? 1) || 1,
    intervalN: Number(input.intervalN ?? input.interval_n ?? 1) || 1,
    anchorStartDate: String(input.anchorStartDate ?? input.anchor_start_date ?? startDate).slice(0, 10),
    startDate,
    endDate,
    sendMode,
    generationMode,
    referencePeriodDays: period,
    targetType,
    groupId: targetType === 'all_sendable' ? null : groupId,
    contractStatus,
    senderNumberId,
    occurrenceIndex: Math.max(0, Number(input.occurrenceIndex ?? input.occurrence_index ?? 0) || 0),
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number} ruleId
 * @param {(config: object) => object} mutate
 */
export async function mutateAiRecurringRuleConfig(executor, scope, ruleId, mutate) {
  const r = await systemQuery(
    executor,
    `
    SELECT ai_recurring_config
    FROM sms_automation_rules
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND deleted_at IS NULL AND trigger_type = 'AI_RECURRING'
    LIMIT 1
    `,
    [ruleId, scope.tenantId, scope.userId],
  )
  const row = r.rows[0]
  if (!row) {
    return null
  }
  const prev = row.ai_recurring_config && typeof row.ai_recurring_config === 'object' ? row.ai_recurring_config : {}
  const next = mutate({ ...prev })
  await systemQuery(
    executor,
    `
    UPDATE sms_automation_rules
    SET ai_recurring_config = $1::jsonb, updated_at = NOW()
    WHERE id = $2 AND tenant_id = $3 AND user_id = $4
    `,
    [JSON.stringify(next), ruleId, scope.tenantId, scope.userId],
  )
  return next
}

/**
 * @param {object} row
 * @param {{ includeInternal?: boolean }} [options] — includeInternal: DB config including nextOccurrenceBody (server-only)
 */
export function mapAiRecurringRuleRowToApi(row, options = {}) {
  const config = row.ai_recurring_config && typeof row.ai_recurring_config === 'object' ? row.ai_recurring_config : {}
  const aiRecurring =
    options.includeInternal === true
      ? { ...config }
      : (() => {
          const { nextOccurrenceBody: _storedPin, ...aiRecurringPublic } = config
          return aiRecurringPublic
        })()
  return {
    id: Number(row.id),
    ruleName: String(row.rule_name ?? ''),
    triggerType: 'AI_RECURRING',
    isActive: row.is_active !== false,
    sendTime: String(row.send_time ?? '10:00').slice(0, 5),
    messageBody: String(row.message_body ?? '{고객명}'),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    aiRecurring,
    pinnedNextOccurrence: mapPinnedNextOccurrenceForApi(config),
    nextScheduledAt: row.next_scheduled_at ? new Date(row.next_scheduled_at).toISOString() : null,
    lastRunAt: row.last_run_at ? new Date(row.last_run_at).toISOString() : null,
    lastRunStatus: row.last_run_status ?? null,
  }
}