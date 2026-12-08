import { getKstDateString } from '../../shared/dateTimeKst.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { loadSmsRecipientCustomersByIds } from './smsRecipientSearchService.js'
import {
  SMS_AI_GROUP_LIST_REFRESH_CAP,
  SMS_AI_GROUP_LIST_REFRESH_STALE_MS,
} from './aiSmsGroupConstants.js'
import { resolveAiSmsGroupMembers } from './resolveAiSmsGroupMembers.js'

const GROUP_SELECT_COLUMNS = `
  id, name, description, recipient_count, last_sent_at, created_at, updated_at,
  group_type, ai_source_text, ai_query, ai_applied_conditions, ai_query_saved_at,
  members_refreshed_at
`

function parseAiQueryField(value) {
  if (value == null) return null
  if (typeof value === 'object') return value
  try {
    return JSON.parse(String(value))
  } catch {
    return null
  }
}

function parseAppliedConditions(value) {
  if (value == null) return null
  if (Array.isArray(value)) return value
  if (typeof value === 'object') {
    return value
  }
  try {
    const parsed = JSON.parse(String(value))
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function mapGroupRow(row) {
  const groupType = String(row.group_type ?? 'MANUAL').toUpperCase() === 'AI' ? 'AI' : 'MANUAL'
  const aiQuery = parseAiQueryField(row.ai_query)
  const conditionsSaved = groupType === 'AI' && aiQuery != null && aiQuery.customerQuery != null
  const legacyStaticMembers = groupType === 'AI' && !conditionsSaved
  return {
    id: Number(row.id),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    recipientCount: Number(row.recipient_count ?? 0),
    lastSentAt: row.last_sent_at ? new Date(row.last_sent_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    groupType,
    conditionsSaved,
    legacyStaticMembers,
    sourceText: row.ai_source_text != null ? String(row.ai_source_text) : null,
    appliedConditions: parseAppliedConditions(row.ai_applied_conditions),
    membersRefreshedAt: row.members_refreshed_at
      ? new Date(row.members_refreshed_at).toISOString()
      : null,
  }
}

async function assertOwnedGroup(executor, scope, groupId) {
  const r = await systemQuery(
    executor,
    `
    SELECT ${GROUP_SELECT_COLUMNS}
    FROM sms_recipient_groups
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND archived_at IS NULL
    LIMIT 1
    `,
    [groupId, scope.tenantId, scope.userId],
  )
  if (r.rowCount === 0) {
    const err = new Error('sms_recipient_group_not_found')
    err.status = 404
    err.publicMessage = '그룹을 찾을 수 없습니다.'
    throw err
  }
  return r.rows[0]
}

export async function replaceGroupMembersInternal(executor, groupId, customerIds) {
  await systemQuery(executor, `DELETE FROM sms_recipient_group_members WHERE group_id = $1`, [groupId])
  const uniqueIds = [...new Set(customerIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
  for (const customerId of uniqueIds) {
    await systemQuery(
      executor,
      `
      INSERT INTO sms_recipient_group_members (group_id, customer_id)
      VALUES ($1, $2)
      ON CONFLICT (group_id, customer_id) DO NOTHING
      `,
      [groupId, customerId],
    )
  }
  await systemQuery(
    executor,
    `
    UPDATE sms_recipient_groups
    SET recipient_count = $2, updated_at = NOW()
    WHERE id = $1
    `,
    [groupId, uniqueIds.length],
  )
  return uniqueIds.length
}

async function replaceGroupMembers(executor, groupId, customerIds) {
  return replaceGroupMembersInternal(executor, groupId, customerIds)
}

function normalizeListTypeFilter(typeRaw) {
  const t = String(typeRaw ?? '')
    .trim()
    .toLowerCase()
  if (t === 'manual') return 'MANUAL'
  if (t === 'ai') return 'AI'
  return null
}

function isDynamicAiGroupRow(row) {
  const groupType = String(row.group_type ?? 'MANUAL').toUpperCase()
  const aiQuery = parseAiQueryField(row.ai_query)
  return groupType === 'AI' && aiQuery != null && aiQuery.customerQuery != null
}

function isRefreshStale(row, nowMs) {
  if (!isDynamicAiGroupRow(row)) {
    return false
  }
  const refreshed = row.members_refreshed_at ? new Date(row.members_refreshed_at).getTime() : 0
  return nowMs - refreshed > SMS_AI_GROUP_LIST_REFRESH_STALE_MS
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {{ type?: string; env?: object }} [options]
 */
export async function listSmsRecipientGroups(executor, scope, options = {}) {
  const typeFilter = normalizeListTypeFilter(options.type)
  const params = [scope.tenantId, scope.userId]
  let typeClause = ''
  if (typeFilter === 'MANUAL') {
    typeClause = ` AND group_type = 'MANUAL'`
  } else if (typeFilter === 'AI') {
    typeClause = ` AND group_type = 'AI'`
  }

  const r = await systemQuery(
    executor,
    `
    SELECT ${GROUP_SELECT_COLUMNS}
    FROM sms_recipient_groups
    WHERE tenant_id = $1 AND user_id = $2 AND archived_at IS NULL${typeClause}
    ORDER BY updated_at DESC, id DESC
    `,
    params,
  )

  const nowMs = Date.now()
  const env = options.env ?? process.env
  let refreshBudget = SMS_AI_GROUP_LIST_REFRESH_CAP
  const rows = [...r.rows]

  for (const row of rows) {
    if (refreshBudget <= 0) {
      break
    }
    if (!isRefreshStale(row, nowMs)) {
      continue
    }
    refreshBudget -= 1
    await resolveAiSmsGroupMembers(
      executor,
      scope,
      row,
      { env, persistSnapshot: true, todayYmd: getKstDateString() },
    )
    const updated = await systemQuery(
      executor,
      `
      SELECT ${GROUP_SELECT_COLUMNS}
      FROM sms_recipient_groups
      WHERE id = $1 AND tenant_id = $2 AND user_id = $3
      LIMIT 1
      `,
      [row.id, scope.tenantId, scope.userId],
    )
    if (updated.rows[0]) {
      const idx = rows.findIndex((x) => Number(x.id) === Number(row.id))
      if (idx >= 0) {
        rows[idx] = updated.rows[0]
      }
    }
  }

  return rows.map(mapGroupRow)
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {object} input
 * @param {{ groupType?: 'MANUAL' | 'AI'; aiFields?: object }} [internal]
 */
export async function createSmsRecipientGroup(executor, scope, input, internal = {}) {
  const name = String(input.name ?? '').trim()
  if (!name) {
    const err = new Error('sms_recipient_group_name_required')
    err.status = 400
    err.publicMessage = '그룹명을 입력해 주세요.'
    throw err
  }
  const customerIds = Array.isArray(input.customerIds) ? input.customerIds : []
  const description = String(input.description ?? '').trim()
  const groupType = internal.groupType === 'AI' ? 'AI' : 'MANUAL'
  const ai = internal.aiFields && typeof internal.aiFields === 'object' ? internal.aiFields : null

  const ins = await systemQuery(
    executor,
    `
    INSERT INTO sms_recipient_groups (
      tenant_id, user_id, name, description, recipient_count,
      group_type, ai_source_text, ai_query, ai_applied_conditions, ai_query_saved_at, members_refreshed_at
    )
    VALUES ($1, $2, $3, $4, 0, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
    RETURNING ${GROUP_SELECT_COLUMNS}
    `,
    [
      scope.tenantId,
      scope.userId,
      name,
      description,
      groupType,
      ai?.sourceText ?? null,
      ai?.aiQuery ? JSON.stringify(ai.aiQuery) : null,
      ai?.appliedConditions ? JSON.stringify(ai.appliedConditions) : null,
      ai?.querySavedAt ?? null,
      ai?.membersRefreshedAt ?? null,
    ],
  )
  const groupId = Number(ins.rows[0].id)
  const count = await replaceGroupMembers(executor, groupId, customerIds)
  const row = { ...ins.rows[0], recipient_count: count }
  return mapGroupRow(row)
}

export async function updateSmsRecipientGroup(executor, scope, groupId, input) {
  const existing = await assertOwnedGroup(executor, scope, groupId)
  const existingType = String(existing.group_type ?? 'MANUAL').toUpperCase()

  if (Array.isArray(input.customerIds) && existingType === 'AI') {
    const err = new Error('sms_ai_group_members_readonly')
    err.status = 400
    err.publicMessage = 'AI 그룹 구성원은 저장된 조건으로 자동 갱신됩니다. 고객 목록을 직접 수정할 수 없습니다.'
    throw err
  }

  const name = input.name != null ? String(input.name).trim() : null
  const description = input.description != null ? String(input.description).trim() : null
  if (name === '') {
    const err = new Error('sms_recipient_group_name_required')
    err.status = 400
    err.publicMessage = '그룹명을 입력해 주세요.'
    throw err
  }

  if (name != null || description != null) {
    await systemQuery(
      executor,
      `
      UPDATE sms_recipient_groups
      SET
        name = COALESCE($4, name),
        description = COALESCE($5, description),
        updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND archived_at IS NULL
      `,
      [groupId, scope.tenantId, scope.userId, name, description],
    )
  }

  if (Array.isArray(input.customerIds)) {
    await replaceGroupMembers(executor, groupId, input.customerIds)
  }

  const row = await assertOwnedGroup(executor, scope, groupId)
  return mapGroupRow(row)
}

export async function archiveSmsRecipientGroup(executor, scope, groupId) {
  await assertOwnedGroup(executor, scope, groupId)
  await systemQuery(
    executor,
    `
    UPDATE sms_recipient_groups
    SET archived_at = NOW(), updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3
    `,
    [groupId, scope.tenantId, scope.userId],
  )
  return { ok: true }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {number} groupId
 * @param {{ env?: object; todayYmd?: string }} [options]
 */
export async function loadSmsRecipientGroupMembers(executor, scope, groupId, options = {}) {
  const row = await assertOwnedGroup(executor, scope, groupId)
  const env = options.env ?? process.env
  const todayYmd = options.todayYmd ?? getKstDateString()

  if (isDynamicAiGroupRow(row)) {
    const resolved = await resolveAiSmsGroupMembers(executor, scope, row, {
      env,
      todayYmd,
      persistSnapshot: true,
    })
    return {
      customerIds: resolved.customerIds,
      customers: resolved.customers,
      blockedReason: resolved.blockedReason,
      legacyStaticMembers: resolved.legacyStaticMembers === true,
    }
  }

  const r = await systemQuery(
    executor,
    `
    SELECT customer_id
    FROM sms_recipient_group_members
    WHERE group_id = $1
    ORDER BY customer_id ASC
    `,
    [groupId],
  )
  const customerIds = r.rows.map((memberRow) => Number(memberRow.customer_id))
  const customers = await loadSmsRecipientCustomersByIds(executor, scope, customerIds)
  const legacyStaticMembers =
    String(row.group_type ?? 'MANUAL').toUpperCase() === 'AI' && !isDynamicAiGroupRow(row)
  return { customerIds, customers, blockedReason: null, legacyStaticMembers }
}

export async function touchSmsRecipientGroupLastSent(executor, scope, groupId) {
  await systemQuery(
    executor,
    `
    UPDATE sms_recipient_groups
    SET last_sent_at = NOW(), updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND archived_at IS NULL
    `,
    [groupId, scope.tenantId, scope.userId],
  )
}

/**
 * AI 정기 자동발송 대상 그룹 검증.
 * @param {'manual_group'|'ai_group'} targetType
 */
export async function assertSmsRecipientGroupForRecurringTarget(executor, scope, targetType, groupId) {
  const normalizedTarget = String(targetType ?? '').toLowerCase()
  const id = Number(groupId)
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('sms_ai_recurring_group_required')
    err.status = 400
    err.publicMessage = '발송 대상 그룹을 선택해 주세요.'
    throw err
  }

  const r = await systemQuery(
    executor,
    `
    SELECT ${GROUP_SELECT_COLUMNS}
    FROM sms_recipient_groups
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND archived_at IS NULL
    LIMIT 1
    `,
    [id, scope.tenantId, scope.userId],
  )
  if (r.rowCount === 0) {
    const err = new Error('sms_recipient_group_not_found')
    err.status = 400
    err.publicMessage = '선택한 그룹을 찾을 수 없습니다.'
    throw err
  }

  const row = r.rows[0]
  const groupType = String(row.group_type ?? 'MANUAL').toUpperCase()
  if (normalizedTarget === 'manual_group' && groupType !== 'MANUAL') {
    const err = new Error('sms_ai_recurring_group_type_mismatch')
    err.status = 400
    err.code = 'sms_ai_recurring_group_type_mismatch'
    err.publicMessage = '수동 그룹 발송 대상에는 수동으로 만든 그룹만 선택할 수 있습니다.'
    throw err
  }
  if (normalizedTarget === 'ai_group' && groupType !== 'AI') {
    const err = new Error('sms_ai_recurring_group_type_mismatch')
    err.status = 400
    err.code = 'sms_ai_recurring_group_type_mismatch'
    err.publicMessage = 'AI 그룹 발송 대상에는 AI로 만든 그룹만 선택할 수 있습니다.'
    throw err
  }
  return row
}