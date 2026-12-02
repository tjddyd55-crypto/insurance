import { safeQuery } from '../utils/dbSafeQuery.js'

/**
 * 병력 분류용 최소 컬럼만 조회. 반환 객체에는 의료 원문이 포함되며 API·로그로 노출하지 않는다.
 * @param {import('pg').Pool | import('pg').PoolClient} pool
 * @param {number[]} customerIds
 */
export async function loadCustomerMedicalHistoryRows(pool, customerIds) {
  const ids = [...new Set(customerIds.map((id) => Number(id)).filter((id) => id > 0))]
  if (!ids.length) {
    return []
  }
  const result = await safeQuery(
    pool,
    `SELECT id, notes, medical FROM customers WHERE id = ANY($1::int[]) AND deleted_at IS NULL`,
    [ids],
  )
  return result.rows.map((row) => ({
    id: Number(row.id),
    notes: row.notes,
    medical: row.medical,
  }))
}