import { loadSmsRecipientGroupMembers, mapGroupRow } from './smsRecipientGroupService.js'
import { searchSmsRecipientCustomers } from './smsRecipientSearchService.js'
import { partitionSmsCustomersBySendability } from './aiSmsGroupSendableSelection.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

async function loadOwnedGroupRow(executor, scope, groupId) {
  const r = await systemQuery(
    executor,
    `
    SELECT id, name, group_type, ai_query, tenant_id, user_id
    FROM sms_recipient_groups
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND archived_at IS NULL
    LIMIT 1
    `,
    [groupId, scope.tenantId, scope.userId],
  )
  return r.rows[0] ?? null
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {{ targetType: string; groupId?: number | null; contractStatus?: string }} config
 * @param {{ env?: object; todayYmd?: string }} [options]
 */
export async function resolveAiRecurringTargetCustomers(executor, scope, config, options = {}) {
  const targetType = String(config.targetType ?? '').toLowerCase()
  const contractStatus = config.contractStatus ?? 'CONTRACTED'
  if (targetType === 'all_sendable') {
    const result = await searchSmsRecipientCustomers(executor, scope, {
      search: '',
      includeBlocked: false,
      contractStatus,
    })
    const partitioned = partitionSmsCustomersBySendability(result.customers)
    return {
      customers: result.customers,
      sendable: partitioned.sendable,
      restricted: partitioned.restricted,
      groupType: null,
      groupName: null,
      groupId: null,
      aiQuery: null,
      targetType,
      matchedCount: result.customers.length,
      blockedReason: null,
    }
  }

  const groupId = Number(config.groupId)
  if (!Number.isInteger(groupId) || groupId <= 0) {
    const err = new Error('sms_ai_recurring_group_required')
    err.status = 400
    err.publicMessage = '발송 대상 그룹이 설정되지 않았습니다.'
    throw err
  }

  const groupRow = await loadOwnedGroupRow(executor, scope, groupId)
  if (!groupRow) {
    const err = new Error('sms_recipient_group_not_found')
    err.status = 400
    err.publicMessage = '선택한 그룹을 찾을 수 없습니다.'
    throw err
  }

  const groupType = String(groupRow.group_type ?? 'MANUAL').toUpperCase()
  const groupName = String(groupRow.name ?? '')
  if (targetType === 'manual_group' && groupType !== 'MANUAL') {
    const err = new Error('sms_ai_recurring_group_type_mismatch')
    err.status = 400
    err.code = 'sms_ai_recurring_group_type_mismatch'
    err.publicMessage = '수동 그룹 규칙에는 수동 그룹만 사용할 수 있습니다. 규칙의 대상 그룹을 확인해 주세요.'
    throw err
  }
  if (targetType === 'ai_group' && groupType !== 'AI') {
    const err = new Error('sms_ai_recurring_group_type_mismatch')
    err.status = 400
    err.code = 'sms_ai_recurring_group_type_mismatch'
    err.publicMessage = 'AI 그룹 규칙에는 AI 그룹만 사용할 수 있습니다. 규칙의 대상 그룹을 확인해 주세요.'
    throw err
  }

  const memberResult = await loadSmsRecipientGroupMembers(executor, scope, groupId, options)
  const customers = (memberResult.customers ?? []).filter(
    (customer) => contractStatus === 'ALL' || (customer.contractStatus ?? 'CONTRACTED') === contractStatus,
  )
  const partitioned = partitionSmsCustomersBySendability(customers)
  return {
    customers,
    sendable: partitioned.sendable,
    restricted: partitioned.restricted,
    groupType: mapGroupRow(groupRow).groupType,
    groupName,
    groupId,
    aiQuery: groupRow.ai_query ?? null,
    targetType,
    matchedCount: customers.length,
    blockedReason: memberResult.blockedReason ?? null,
    legacyStaticMembers: memberResult.legacyStaticMembers === true,
  }
}