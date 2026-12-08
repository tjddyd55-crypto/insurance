import { createHash } from 'node:crypto'

function rowToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    caseId: row.case_id,
    requestIds: row.request_ids ?? [],
    signerRole: row.signer_role,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    verifyFailures: row.verify_failures ?? 0,
    verifiedAt: row.verified_at,
    completedAt: row.completed_at,
    revokedAt: row.revoked_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
  }
}

/**
 * @param {string} rawToken
 */
export function hashClaimSignLinkToken(rawToken) {
  return createHash('sha256').update(String(rawToken ?? ''), 'utf8').digest('hex')
}

export async function revokeOpenLinksForCaseRole(pool, caseId, signerRole) {
  await pool.query(
    `
    UPDATE insurance_claim_sign_links
    SET revoked_at = NOW()
    WHERE case_id = $1 AND signer_role = $2
      AND completed_at IS NULL AND revoked_at IS NULL
    `,
    [caseId, signerRole],
  )
}

export async function createSignLink(pool, input) {
  const { rows } = await pool.query(
    `
    INSERT INTO insurance_claim_sign_links
      (case_id, request_ids, signer_role, token_hash, expires_at, created_by)
    VALUES ($1, CAST($2 AS jsonb), $3, $4, $5, $6)
    RETURNING *
    `,
    [
      input.caseId,
      JSON.stringify(input.requestIds ?? []),
      input.signerRole,
      input.tokenHash,
      input.expiresAt,
      input.createdBy ?? null,
    ],
  )
  return rowToDto(rows[0])
}

export async function getSignLinkByTokenHash(pool, tokenHash) {
  const { rows } = await pool.query(
    `
    SELECT * FROM insurance_claim_sign_links
    WHERE token_hash = $1
    LIMIT 1
    `,
    [tokenHash],
  )
  return rowToDto(rows[0])
}

export async function incrementVerifyFailures(pool, linkId) {
  const { rows } = await pool.query(
    `
    UPDATE insurance_claim_sign_links
    SET verify_failures = verify_failures + 1
    WHERE id = $1
    RETURNING *
    `,
    [linkId],
  )
  return rowToDto(rows[0])
}

export async function markSignLinkVerified(pool, linkId) {
  const { rows } = await pool.query(
    `
    UPDATE insurance_claim_sign_links
    SET verified_at = COALESCE(verified_at, NOW())
    WHERE id = $1
    RETURNING *
    `,
    [linkId],
  )
  return rowToDto(rows[0])
}

export async function markSignLinkCompleted(pool, linkId) {
  const { rows } = await pool.query(
    `
    UPDATE insurance_claim_sign_links
    SET completed_at = NOW()
    WHERE id = $1 AND completed_at IS NULL
    RETURNING *
    `,
    [linkId],
  )
  return rowToDto(rows[0])
}