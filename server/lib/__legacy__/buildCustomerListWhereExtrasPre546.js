/**
 * PRE-#546 (9745b2472) copy of buildCustomerListWhereExtras — contract filter only.
 * Parses/sorts/joins stay on current customerConsultationListQuery.js (unchanged since baseline).
 */
import { isCustomerContractStatus } from '../../customers/customerContractStatus.js'
import {
  buildConsultationFilterSql,
  buildCustomerListOrderBy,
  buildFollowUpFilterSql,
  escapeIlikePattern,
  parseConsultationDateRangeQuery,
  parseConsultationFilterQuery,
  parseConsultationKeywordQuery,
  parseCustomerListSortQuery,
} from '../customerConsultationListQuery.js'
import { parseInflowSourceFilterQuery } from '../customerInflowSource.js'
import { parseFollowUpFilterQuery, parseNextContactDateRangeQuery } from '../customerConsultationFollowUp.js'

/**
 * @param {Record<string, unknown>} query
 * @param {{ userPlaceholder: string, gaPlaceholder: string, paramStart: number }} ctx
 */
export function buildCustomerListWhereExtrasPre546(query, ctx) {
  const errors = []
  const whereFragments = []
  const params = []
  let nextIdx = ctx.paramStart

  if (query.contractStatus !== undefined) {
    if (isCustomerContractStatus(query.contractStatus)) {
      whereFragments.push(`c.contract_status = $${nextIdx++}`)
      params.push(query.contractStatus)
    } else {
      errors.push('고객 계약 구분이 올바르지 않습니다.')
    }
  }

  const consult = parseConsultationFilterQuery(query)
  if (consult.error) {
    errors.push(consult.error)
  }
  const consultSql = buildConsultationFilterSql(consult.mode, consult.cutoffDate)
  if (consultSql.clause) {
    if (consult.mode === 'no_since' && consult.cutoffDate) {
      const ph = `$${nextIdx++}`
      whereFragments.push(consultSql.clause.replace('$CUTOFF', ph))
      params.push(consult.cutoffDate)
    } else {
      whereFragments.push(consultSql.clause)
    }
  }

  const inflow = parseInflowSourceFilterQuery(query)
  if (inflow.error) {
    errors.push(inflow.error)
  }
  if (inflow.value === '__unset__') {
    whereFragments.push(`(c.inflow_source IS NULL OR TRIM(c.inflow_source) = '')`)
  } else if (inflow.value) {
    whereFragments.push(`c.inflow_source = $${nextIdx++}`)
    params.push(inflow.value)
  }

  const keyword = parseConsultationKeywordQuery(query)
  if (keyword.error) {
    errors.push(keyword.error)
  }
  if (keyword.value) {
    whereFragments.push(`EXISTS (
      SELECT 1 FROM customer_consultations ckw
      WHERE ckw.customer_id = c.id
        AND ckw.user_id = ${ctx.userPlaceholder}::text
        AND ckw.ga_id = ${ctx.gaPlaceholder}::integer
        AND ckw.body ILIKE $${nextIdx++} ESCAPE '\\'
    )`)
    params.push(`%${escapeIlikePattern(keyword.value)}%`)
  }

  const dateRange = parseConsultationDateRangeQuery(query)
  if (dateRange.error) {
    errors.push(dateRange.error)
  }
  if (dateRange.from || dateRange.to) {
    const parts = [
      'EXISTS (',
      '  SELECT 1 FROM customer_consultations cdr',
      '  WHERE cdr.customer_id = c.id',
      `    AND cdr.user_id = ${ctx.userPlaceholder}::text`,
      `    AND cdr.ga_id = ${ctx.gaPlaceholder}::integer`,
    ]
    if (dateRange.from) {
      parts.push(`    AND cdr.consultation_date >= $${nextIdx++}::date`)
      params.push(dateRange.from)
    }
    if (dateRange.to) {
      parts.push(`    AND cdr.consultation_date <= $${nextIdx++}::date`)
      params.push(dateRange.to)
    }
    parts.push(')')
    whereFragments.push(parts.join('\n'))
  }

  const followUp = parseFollowUpFilterQuery(query)
  if (followUp.error) {
    errors.push(followUp.error)
  }
  if (followUp.mode) {
    whereFragments.push(buildFollowUpFilterSql(followUp.mode, ctx.userPlaceholder, ctx.gaPlaceholder))
  }

  const nextContactRange = parseNextContactDateRangeQuery(query)
  if (nextContactRange.error) {
    errors.push(nextContactRange.error)
  }
  if (nextContactRange.from) {
    whereFragments.push(`fu.follow_up_next_contact_date >= $${nextIdx++}::date`)
    params.push(nextContactRange.from)
  }
  if (nextContactRange.to) {
    whereFragments.push(`fu.follow_up_next_contact_date <= $${nextIdx++}::date`)
    params.push(nextContactRange.to)
  }

  const sort = parseCustomerListSortQuery(query)
  if (sort.error) {
    errors.push(sort.error)
  }

  return {
    whereFragments,
    params,
    orderBy: buildCustomerListOrderBy(sort.mode),
    errors,
  }
}