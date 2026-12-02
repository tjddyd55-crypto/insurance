import { loadSmsRecipientGroupMembers } from './smsRecipientGroupService.js'
import { searchSmsRecipientCustomers } from './smsRecipientSearchService.js'
import { partitionSmsCustomersBySendability } from './aiSmsGroupSendableSelection.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {{ targetType: string; groupId?: number | null }} config
 */
export async function resolveAiRecurringTargetCustomers(executor, scope, config) {
  const targetType = String(config.targetType ?? '').toLowerCase()
  if (targetType === 'all_sendable') {
    const result = await searchSmsRecipientCustomers(executor, scope, {
      search: '',
      includeBlocked: false,
    })
    const partitioned = partitionSmsCustomersBySendability(result.customers)
    return {
      customers: result.customers,
      sendable: partitioned.sendable,
      restricted: partitioned.restricted,
    }
  }

  const groupId = Number(config.groupId)
  if (!Number.isInteger(groupId) || groupId <= 0) {
    const err = new Error('sms_ai_recurring_group_required')
    err.status = 400
    err.publicMessage = '발송 대상 그룹이 설정되지 않았습니다.'
    throw err
  }

  const { customers } = await loadSmsRecipientGroupMembers(executor, scope, groupId)
  const partitioned = partitionSmsCustomersBySendability(customers)
  return {
    customers,
    sendable: partitioned.sendable,
    restricted: partitioned.restricted,
  }
}