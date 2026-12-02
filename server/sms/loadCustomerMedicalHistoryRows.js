import { systemQuery } from '../utils/dbSafeQuery.js'

/**
 * 병력 분류용 최소 컬럼만 조회. 반환 객체에는 의료 원문이 포함되며 API·로그로 노출하지 않는다.
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number[]} customerIds
 */
export async function loadCustomerMedicalHistoryRows(executor, scope, customerIds) {
  const ids = [...new Set(customerIds.map((id) => Number(id)).filter((id) => id > 0))]
  if (!ids.length) {
    return []
  }
  const result = await systemQuery(
    executor,
    `
    SELECT c.id, c.notes, c.medical
    FROM customers c
    INNER JOIN users u ON u.id = c.user_id
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id
    WHERE c.user_id = $1
      AND t.id = $2
      AND c.id = ANY($3::int[])
      AND c.deleted_at IS NULL
    `,
    [scope.userId, scope.tenantId, ids],
  )
  return result.rows.map((row) => ({
    id: Number(row.id),
    notes: row.notes,
    medical: row.medical,
  }))
}