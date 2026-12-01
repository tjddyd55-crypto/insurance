import {
  buildCustomerConsultationSummaryJoin,
  buildCustomerFollowUpSummaryJoin,
  buildCustomerListWhereExtras,
} from '../lib/customerConsultationListQuery.js'
import { resolveCustomerVisibilitySqlForSelect } from '../lib/customerRowVisibilitySql.js'
import { parseGaId } from '../lib/parseGaId.js'
import { safeQuery } from '../utils/dbSafeQuery.js'
import { buildGenericCustomerSemanticFilterSql } from '../ai-assistant/query-engine/genericCustomerQueryEngine.js'
import { loadSmsRecipientCustomersByIds, MAX_SEARCH_RESULTS } from './smsRecipientSearchService.js'

export const SMS_AI_GROUP_SEARCH_LIMIT = MAX_SEARCH_RESULTS

/**
 * @param {import('pg').Pool | import('pg').PoolClient} pool
 * @param {import('express').Request} req
 * @param {{ customerQueryAst?: { filters?: object[] } | null }} input
 */
export async function searchSmsCustomersBySemanticQuery(pool, req, input = {}) {
  const userId = String(req.user?.id ?? req.user?.userId ?? '')
  const gaId = parseGaId(req.user?.gaId)
  const filters = Array.isArray(input.customerQueryAst?.filters) ? input.customerQueryAst.filters : []

  if (!userId || gaId == null) {
    return { customerIds: [], total: 0, blocked: true, reason: 'auth' }
  }
  if (req.user?.customerAccess === 'none') {
    return { customerIds: [], total: 0, blocked: true, reason: 'access_none' }
  }

  const vis = resolveCustomerVisibilitySqlForSelect(req, userId, gaId)
  if (vis.blocked) {
    return { customerIds: [], total: 0, blocked: true, reason: 'visibility' }
  }

  const plc = vis.params.length
  const lcUserPlace = `$${plc + 1}`
  const lcGaPlace = `$${plc + 2}`
  const filterBuilt = buildCustomerListWhereExtras({}, {
    userPlaceholder: lcUserPlace,
    gaPlaceholder: lcGaPlace,
    paramStart: plc + 3,
  })
  const structured = filters.length
    ? buildGenericCustomerSemanticFilterSql(filters, {
        userPlaceholder: lcUserPlace,
        gaPlaceholder: lcGaPlace,
        paramStart: plc + 3 + filterBuilt.params.length,
      })
    : { whereFragments: [], params: [], semanticKeys: [] }

  const allFragments = [...filterBuilt.whereFragments, ...structured.whereFragments]
  const filterClause = allFragments.length > 0 ? ` AND ${allFragments.join(' AND ')}` : ''
  const filterParams = [...filterBuilt.params, ...structured.params]
  const summaryJoin = `${buildCustomerConsultationSummaryJoin(lcUserPlace, lcGaPlace)}${buildCustomerFollowUpSummaryJoin(lcUserPlace, lcGaPlace)}`
  const countParams = [...vis.params, userId, gaId, ...filterParams]

  const countResult = await safeQuery(
    pool,
    `
    SELECT COUNT(DISTINCT c.id)::int AS c
    FROM customers c
    ${summaryJoin}
    WHERE (${vis.clause}) AND c.deleted_at IS NULL${filterClause}
    `,
    countParams,
  )
  const total = Number(countResult.rows[0]?.c ?? 0)

  if (total === 0) {
    return { customerIds: [], total: 0, blocked: false, semanticKeys: structured.semanticKeys ?? [] }
  }

  const limitPlace = `$${plc + 3 + filterParams.length}`
  const listParams = [...vis.params, userId, gaId, ...filterParams, SMS_AI_GROUP_SEARCH_LIMIT]
  // GROUP BY c.id (not DISTINCT + leftover ORDER BY) so Postgres accepts the id-only select.
  const result = await safeQuery(
    pool,
    `
    SELECT c.id
    FROM customers c
    ${summaryJoin}
    WHERE (${vis.clause}) AND c.deleted_at IS NULL${filterClause}
    GROUP BY c.id
    ORDER BY c.id DESC
    LIMIT ${limitPlace}::integer
    `,
    listParams,
  )

  const customerIds = result.rows
    .map((row) => Number(row.id))
    .filter((id) => Number.isInteger(id) && id > 0)

  return {
    customerIds,
    total,
    blocked: false,
    capped: total > customerIds.length,
    semanticKeys: structured.semanticKeys ?? [],
    queryEngine: 'SEMANTIC_GENERIC_V1',
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number[]} customerIds
 */
export async function summarizeSmsAiGroupCustomers(executor, scope, customerIds) {
  const customers = await loadSmsRecipientCustomersByIds(executor, scope, customerIds)
  const sendable = customers.filter((c) => c.canSend).length
  const restricted = customers.length - sendable
  return {
    customers,
    totalCount: customers.length,
    sendableCount: sendable,
    restrictedCount: restricted,
  }
}