/**
 * PRE-#546 GET /api/customers list SQL assembly (9745b2472 server/index.js handler).
 */
import {
  buildCustomerConsultationSummaryJoin,
  buildCustomerFollowUpSummaryJoin,
} from '../customerConsultationListQuery.js'
import { buildCustomerListWhereExtrasPre546 } from './buildCustomerListWhereExtrasPre546.js'

const CUSTOMERS_LIST_SELECT = `
        SELECT
          c.id, c.user_id, c.name, c.birth_date, c.ssn, c.phone, c.carrier, c.address, c.height, c.weight, c.job, c.driving, c.medical,
          c.car_number, c.car_model, c.car_year, c.renewal_date,
          c.gender, c.insurance_age, c.next_age_date, c.is_driver, c.car_type, c.notes,
          c.is_favorite, c.created_at,
          c.crm_extension,
          c.inflow_source,
          c.referrer_name,
          c.sms_opt_out, c.contract_status,
          CASE WHEN c.contract_status = 'UNCONTRACTED' THEN ARRAY(
            SELECT DISTINCT cf.label
            FROM customer_custom_fields cf
            WHERE cf.customer_id = c.id AND cf.user_id = PLACEHOLDER_USER
              AND cf.ga_id = PLACEHOLDER_GA AND cf.deleted_at IS NULL AND cf.value = '휴대폰 연락처'
            ORDER BY cf.label
          ) ELSE ARRAY[]::text[] END AS device_contact_labels,
          lc.last_consult_date,
          lc.consultation_count,
          lcm.last_consultation_body,
          fu.follow_up_next_contact_date,
          fu.follow_up_status,
          fu.follow_up_contact_result,
          fu.follow_up_note
        FROM customers c`

/**
 * @param {{
 *   visClause: string,
 *   visParams: unknown[],
 *   userId: string,
 *   gaId: number,
 *   rawQuery: Record<string, unknown>,
 *   limit: number,
 *   offset?: number,
 *   useOffset?: boolean,
 * }} input
 */
export function buildCustomersListSqlPlanPre546(input) {
  const {
    visClause,
    visParams,
    userId,
    gaId,
    rawQuery,
    limit,
    offset = 0,
    useOffset = false,
  } = input

  const plc = visParams.length
  const lcUserPlace = `$${plc + 1}`
  const lcGaPlace = `$${plc + 2}`
  const paramStart = plc + 3
  const filterBuilt = buildCustomerListWhereExtrasPre546(
    {
      ...rawQuery,
      contractStatus: rawQuery.contractStatus ?? 'CONTRACTED',
    },
    {
      userPlaceholder: lcUserPlace,
      gaPlaceholder: lcGaPlace,
      paramStart,
    },
  )
  const filterClause =
    filterBuilt.whereFragments.length > 0 ? ` AND ${filterBuilt.whereFragments.join(' AND ')}` : ''
  const filterParams = filterBuilt.params
  const limitPlace = `$${plc + 3 + filterParams.length}`
  const offsetPlace = `$${plc + 4 + filterParams.length}`
  const listParams = [...visParams, userId, gaId, ...filterParams, limit, ...(useOffset ? [offset] : [])]
  const countParams = [...visParams, userId, gaId, ...filterParams]
  const summaryJoin = `${buildCustomerConsultationSummaryJoin(lcUserPlace, lcGaPlace)}${buildCustomerFollowUpSummaryJoin(lcUserPlace, lcGaPlace)}`
  const orderBy = filterBuilt.orderBy

  const selectBlock = CUSTOMERS_LIST_SELECT.replace('PLACEHOLDER_USER', lcUserPlace).replace(
    'PLACEHOLDER_GA',
    lcGaPlace,
  )

  const listSql = `
        ${selectBlock}
        ${summaryJoin}
        WHERE (${visClause}) AND c.deleted_at IS NULL${filterClause}
        ORDER BY ${orderBy}
        LIMIT ${limitPlace}::integer ${useOffset ? `OFFSET ${offsetPlace}::integer` : ''}
        `

  const countSql = `
        SELECT COUNT(*) AS c
        FROM customers c
        ${summaryJoin}
        WHERE (${visClause}) AND c.deleted_at IS NULL${filterClause}
        `

  return {
    errors: filterBuilt.errors,
    listSql,
    countSql,
    listParams,
    countParams,
  }
}

/**
 * PRE-#546 handler offset rule.
 * @param {Record<string, unknown>} rawQuery
 */
export function legacyCustomerListUseOffset(rawQuery) {
  return rawQuery.contractStatus === 'UNCONTRACTED' && rawQuery.offset !== undefined
}