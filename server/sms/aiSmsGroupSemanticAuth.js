import { parseGaId } from '../lib/parseGaId.js'
import { pickPrimaryTenantMembershipForLogin } from '../lib/tenantMembershipAuth.js'
import { resolveTenantIdForUser } from '../insurance-billing/subscriptionLifecycle.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

/**
 * 스케줄러·동적 AI 그룹 조회용 req.user 대체 객체.
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 */
export async function buildSmsSemanticSearchAuthContext(executor, scope) {
  const userId = String(scope.userId ?? '').trim()
  if (!userId) {
    return { blocked: true, blockedReason: 'user_not_found' }
  }

  const userRes = await systemQuery(
    executor,
    `
    SELECT id, ga_id, role, username
    FROM users
    WHERE id = $1
      AND is_deleted = false
      AND LOWER(TRIM(COALESCE(status::text, 'active'))) = 'active'
    LIMIT 1
    `,
    [userId],
  )
  const userRow = userRes.rows[0]
  if (!userRow) {
    return { blocked: true, blockedReason: 'user_not_found' }
  }

  const gaId = parseGaId(userRow.ga_id)
  if (scope.gaId != null && Number.isInteger(scope.gaId) && scope.gaId > 0 && gaId !== scope.gaId) {
    return { blocked: true, blockedReason: 'ga_mismatch' }
  }

  const tenantId =
    Number.isSafeInteger(scope.tenantId) && scope.tenantId > 0
      ? scope.tenantId
      : await resolveTenantIdForUser(executor, userId, gaId)
  if (!(Number.isSafeInteger(tenantId) && tenantId > 0)) {
    return { blocked: true, blockedReason: 'tenant_not_found' }
  }

  const membership = gaId != null ? await pickPrimaryTenantMembershipForLogin(executor, userId, gaId) : null
  let customerAccess = 'own'
  let customerTenantDbId = tenantId
  if (membership?.tenant_id != null) {
    const membTenant = Number(membership.tenant_id)
    if (Number.isSafeInteger(membTenant) && membTenant > 0) {
      customerTenantDbId = membTenant
    }
    const ca = String(membership.customer_access ?? '').trim().toLowerCase()
    if (ca === 'none' || ca === 'own' || ca === 'tenant' || ca === 'assigned') {
      customerAccess = ca
    }
  }

  if (customerTenantDbId !== tenantId) {
    return { blocked: true, blockedReason: 'tenant_mismatch' }
  }

  if (customerAccess === 'none') {
    return { blocked: true, blockedReason: 'access_none' }
  }

  const role = String(userRow.role ?? '').trim()
  const req = {
    user: {
      id: userId,
      userId,
      gaId,
      role,
      customerAccess,
      customerTenantDbId,
    },
  }

  return { blocked: false, req }
}