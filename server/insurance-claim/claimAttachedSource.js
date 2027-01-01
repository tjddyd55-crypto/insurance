// Only pass linkedRequestId from the persisted case attachment, never the picker payload.
export async function loadOwnedCustomerAppFile(pool, gaId, userId, customerId, fileId, linkedRequestId = null) {
  const { rows } = await pool.query(
    `
    SELECT f.id, f.storage_key, f.file_name, f.content_type, f.file_size, f.request_id, f.customer_id
    FROM customer_claim_request_files f
    INNER JOIN customers c ON c.id = f.customer_id
    WHERE f.id = $1 AND (f.customer_id = $2 OR (f.request_id = $5 AND EXISTS (
      SELECT 1 FROM customer_claim_requests origin WHERE origin.id = f.request_id AND origin.customer_id = f.customer_id
    ))) AND c.ga_id = $3
      AND c.deleted_at IS NULL
      AND COALESCE(c.owner_user_id, c.user_id) = $4
    LIMIT 1
    `,
    [fileId, customerId, gaId, userId, linkedRequestId],
  )
  return rows[0] ?? null
}

