import { getKstDateString } from '../../shared/dateTimeKst.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { buildSmsSemanticSearchAuthContext } from './aiSmsGroupSemanticAuth.js'
import { compileAiSmsGroupQuery, searchAiSmsGroupCustomers } from './aiSmsGroupQueryCompile.js'
import { resolveRelativeDatesInCustomerQuery } from './aiSmsGroupRelativeDates.js'
import { isSmsAiGroupMedicalFilterEnabled } from './smsAiGroupMedicalFilterConfig.js'
import { loadSmsRecipientCustomersByIds } from './smsRecipientSearchService.js'
import { replaceGroupMembersInternal } from './smsRecipientGroupService.js'

/**
 * @param {object | null} aiQueryRow ai_query JSONB
 * @param {string} todayYmd
 * @param {object} env
 */
export function buildCustomerQueryFromStoredAiQuery(aiQueryRow, todayYmd, env) {
  if (!aiQueryRow || typeof aiQueryRow !== 'object') {
    return { ok: false, code: 'AI_QUERY_MISSING', blockedReason: 'conditions_not_saved' }
  }
  const raw = aiQueryRow.customerQuery ?? aiQueryRow.customer_query
  if (!raw || typeof raw !== 'object') {
    return { ok: false, code: 'AI_QUERY_MISSING', blockedReason: 'conditions_not_saved' }
  }
  const storedMedical = aiQueryRow.medicalFilter ?? aiQueryRow.medical_filter ?? null
  if (storedMedical && !isSmsAiGroupMedicalFilterEnabled(env)) {
    return {
      ok: false,
      code: 'MEDICAL_FILTER_DISABLED',
      blockedReason: 'medical_filter_disabled',
    }
  }

  const resolved = resolveRelativeDatesInCustomerQuery(raw, todayYmd)
  const compiled = compileAiSmsGroupQuery(resolved, {
    nlText: '',
    todayYmd,
    env,
    skipMedicalGate: true,
  })
  if (!compiled.ok) {
    return {
      ok: false,
      code: compiled.code,
      blockedReason: compiled.blockedReason ?? compiled.code,
      message: compiled.message,
    }
  }
  return {
    ok: true,
    compiled: {
      searchAst: compiled.searchAst,
      medicalFilter: storedMedical ?? compiled.medicalFilter,
    },
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string; gaId?: number | null }} scope
 * @param {object} groupRow DB row (group_type, ai_query, ...)
 * @param {{ todayYmd?: string; env?: object; persistSnapshot?: boolean }} options
 */
export async function resolveAiSmsGroupMembers(executor, scope, groupRow, options = {}) {
  const todayYmd = options.todayYmd ?? getKstDateString()
  const env = options.env ?? process.env
  const persistSnapshot = options.persistSnapshot !== false
  const groupId = Number(groupRow.id)

  const auth = await buildSmsSemanticSearchAuthContext(executor, scope)
  if (auth.blocked) {
    return {
      customers: [],
      customerIds: [],
      matchedCount: 0,
      refreshedAt: null,
      blockedReason: auth.blockedReason ?? 'access_blocked',
    }
  }

  let aiQuery = groupRow.ai_query ?? null
  if (typeof aiQuery === 'string') {
    try {
      aiQuery = JSON.parse(aiQuery)
    } catch {
      aiQuery = null
    }
  }

  const built = buildCustomerQueryFromStoredAiQuery(aiQuery, todayYmd, env)
  if (!built.ok) {
    if (built.blockedReason === 'conditions_not_saved') {
      const memberRows = await systemQuery(
        executor,
        `
        SELECT customer_id
        FROM sms_recipient_group_members
        WHERE group_id = $1
        ORDER BY customer_id ASC
        `,
        [groupId],
      )
      const customerIds = memberRows.rows.map((row) => Number(row.customer_id))
      const customers = await loadSmsRecipientCustomersByIds(executor, scope, customerIds)
      return {
        customers,
        customerIds,
        matchedCount: customerIds.length,
        refreshedAt: null,
        blockedReason: null,
        legacyStaticMembers: true,
      }
    }
    return {
      customers: [],
      customerIds: [],
      matchedCount: 0,
      refreshedAt: null,
      blockedReason: built.blockedReason ?? 'conditions_not_saved',
      legacyStaticMembers: false,
    }
  }

  const searchResult = await searchAiSmsGroupCustomers(executor, auth.req, { ...built.compiled, contractStatus: aiQuery?.contractStatus }, scope)
  if (searchResult.blocked) {
    return {
      customers: [],
      customerIds: [],
      matchedCount: 0,
      refreshedAt: null,
      blockedReason: searchResult.blockedReason ?? 'access_blocked',
    }
  }

  const customerIds = searchResult.customerIds
  const customers = await loadSmsRecipientCustomersByIds(executor, scope, customerIds)
  const refreshedAt = new Date().toISOString()

  if (persistSnapshot) {
    await replaceGroupMembersInternal(executor, groupId, customerIds)
    await systemQuery(
      executor,
      `
      UPDATE sms_recipient_groups
      SET members_refreshed_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2 AND user_id = $3
      `,
      [groupId, scope.tenantId, scope.userId],
    )
  }

  return {
    customers,
    customerIds,
    matchedCount: customerIds.length,
    refreshedAt,
    blockedReason: null,
    legacyStaticMembers: false,
  }
}