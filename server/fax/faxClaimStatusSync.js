/** @typedef {'not_ready'|'pending'|'sending'|'sent'|'failed'} ClaimRequestFaxStatus */

/**
 * @param {string} jobStatus fax_jobs.status
 * @param {Date | string | null | undefined} createdAt
 * @returns {ClaimRequestFaxStatus | null} null = leave column unchanged
 */
export function mapJobStatusToClaimFaxStatus(jobStatus, createdAt) {
  const s = String(jobStatus ?? '')
  if (['QUEUED', 'SUBMITTING', 'ACCEPTED', 'SENDING'].includes(s)) return 'sending'
  if (s === 'UNKNOWN') {
    const created = createdAt ? new Date(createdAt).getTime() : NaN
    if (Number.isFinite(created) && Date.now() - created >= 24 * 60 * 60 * 1000) {
      return 'failed'
    }
    return 'sending'
  }
  if (s === 'SUCCESS' || s === 'PARTIAL_SUCCESS') return 'sent'
  if (s === 'FAILED' || s === 'CANCELED') return 'failed'
  return null
}

/**
 * Latest fax job for the request determines insurance_claim_requests.fax_status.
 *
 * @param {import('pg').PoolClient} db
 * @param {number} requestId
 */
export async function syncClaimFaxStatusForRequest(db, requestId) {
  const {
    rows: [latest],
  } = await db.query(
    `SELECT status, created_at FROM fax_jobs WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1`,
    [requestId],
  )
  if (!latest) return
  const next = mapJobStatusToClaimFaxStatus(latest.status, latest.created_at)
  if (!next) return
  await db.query(
    `UPDATE insurance_claim_requests SET fax_status=$2, updated_at=now() WHERE id=$1`,
    [requestId, next],
  )
}