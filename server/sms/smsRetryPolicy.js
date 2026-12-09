import { systemQuery } from '../utils/dbSafeQuery.js'

export async function loadConfirmedRetrySources(executor, scope, campaignId, customerIds) {
  const ids = [...new Set(Array.isArray(customerIds) ? customerIds.map(Number) : [])]
  if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) throw retryError()
  const result = await systemQuery(executor, `
    SELECT r.id, r.customer_id FROM sms_recipients r
    JOIN sms_campaigns c ON c.id = r.campaign_id AND c.tenant_id = r.tenant_id
    WHERE c.id = $1 AND c.tenant_id = $2 AND c.user_id = $3
      AND c.status IN ('completed','failed') AND r.status = 'failed'
      AND r.provider_message_id IS NULL AND r.retry_claimed_at IS NULL
      AND COALESCE(r.fail_reason, '') !~* '(network|timeout|통신|시간 초과|응답 없음)'
      AND r.customer_id = ANY($4::int[])
  `, [campaignId, scope.tenantId, scope.userId, ids])
  const sources = new Map(result.rows.map(r => [Number(r.customer_id), Number(r.id)]))
  if (sources.size !== ids.length || result.rows.length !== ids.length) throw retryError()
  return sources
}
function retryError() {
  const error = new Error('sms_retry_not_confirmed')
  error.status = 409
  error.publicMessage = '실패가 확정되고 아직 재발송되지 않은 고객만 선택해 주세요.'
  return error
}
