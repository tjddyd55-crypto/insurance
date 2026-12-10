import {
  buildCustomerConsultationSummaryJoin,
  buildCustomerFollowUpSummaryJoin,
  buildCustomerListWhereExtras,
} from '../lib/customerConsultationListQuery.js'
import { resolveCustomerVisibilitySqlForSelect } from '../lib/customerRowVisibilitySql.js'
import { parseGaId } from '../lib/parseGaId.js'
import { safeQuery } from '../utils/dbSafeQuery.js'
import { buildGenericCustomerQueryFilterSql } from '../ai-assistant/query-engine/genericCustomerQueryEngine.js'
import { loadSmsRecipientCustomersByIds } from './smsRecipientSearchService.js'
import {
  collectDescendingIdPages,
  partitionSmsCustomersBySendability,
} from './aiSmsGroupSendableSelection.js'

/** ID 조회 페이지 크기. 결과 상한이 아니며, 페이지를 이어 전체 id 를 모은다. */
export const SMS_AI_GROUP_ID_PAGE_SIZE = 1000

/**
 * @param {import('pg').Pool | import('pg').PoolClient} pool
 * @param {import('express').Request} req
 * @param {{ customerQueryAst?: { filters?: object[]; anyOf?: { filters?: object[] }[] } | null }} input
 */
export async function searchSmsCustomersBySemanticQuery(pool, req, input = {}) {
  const userId = String(req.user?.id ?? req.user?.userId ?? '')
  const gaId = parseGaId(req.user?.gaId)
  const customerQueryAst = input.customerQueryAst ?? { filters: [], anyOf: [] }
  const hasPredicate =
    (customerQueryAst.filters ?? []).length > 0 ||
    (customerQueryAst.anyOf ?? []).some((g) => (g.filters ?? []).length > 0)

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
  const contractStatus = input.contractStatus ?? 'CONTRACTED'
  const filterBuilt = buildCustomerListWhereExtras(contractStatus === 'ALL' ? {} : { contractStatus }, {
    userPlaceholder: lcUserPlace,
    gaPlaceholder: lcGaPlace,
    paramStart: plc + 3,
  })
  if (filterBuilt.errors.length) return { customerIds: [], total: 0, blocked: true, reason: 'contract_status' }
  const structured = hasPredicate
    ? buildGenericCustomerQueryFilterSql(customerQueryAst, {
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

  const customerIds = await collectDescendingIdPages(async (cursor, pageSize) => {
    const params = [...vis.params, userId, gaId, ...filterParams]
    let cursorClause = ''
    if (cursor != null) {
      params.push(cursor)
      cursorClause = ` AND c.id < $${params.length}`
    }
    params.push(pageSize)
    const limitPlace = `$${params.length}`
    // GROUP BY c.id (not DISTINCT + leftover ORDER BY) so Postgres accepts the id-only select.
    const result = await safeQuery(
      pool,
      `
      SELECT c.id
      FROM customers c
      ${summaryJoin}
      WHERE (${vis.clause}) AND c.deleted_at IS NULL${filterClause}${cursorClause}
      GROUP BY c.id
      ORDER BY c.id DESC
      LIMIT ${limitPlace}::integer
      `,
      params,
    )
    return result.rows.map((row) => Number(row.id))
  }, SMS_AI_GROUP_ID_PAGE_SIZE)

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
  const loaded = await loadSmsRecipientCustomersByIds(executor, scope, customerIds)
  const split = partitionSmsCustomersBySendability(loaded)
  return {
    customers: loaded,
    sendableCustomers: split.sendable,
    restrictedCustomers: split.restricted,
    totalCount: split.sendableCount + split.restrictedCount,
    sendableCount: split.sendableCount,
    restrictedCount: split.restrictedCount,
  }
}