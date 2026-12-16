import { USER_NOTIFICATION_TYPES } from '../notifications/userNotificationTypes.js'
import { safeQuery } from '../utils/dbSafeQuery.js'

/**
 * @param {number} caseId
 */
export function claimCaseDetailPath(caseId) {
  return `/insurance-claim/cases/${caseId}/detail`
}

/**
 * Exactly-once per fax job (fax_jobs.failure_notified_at).
 *
 * @param {import('pg').PoolClient} db
 * @param {object} job fax_jobs row (terminal failure)
 */
export async function notifyFaxSendFailedIfNeeded(db, job) {
  const terminalFail = ['FAILED', 'CANCELED'].includes(String(job.status ?? ''))
  const unknownExpired =
    job.status === 'UNKNOWN' &&
    job.created_at &&
    Date.now() - new Date(job.created_at).getTime() >= 24 * 60 * 60 * 1000
  if (!terminalFail && !unknownExpired) return

  const {
    rows: [marked],
  } = await db.query(
    `UPDATE fax_jobs SET failure_notified_at=now()
 WHERE id=$1 AND failure_notified_at IS NULL
 RETURNING id, actor, ga_id, case_id, company, reason`,
    [job.id],
  )
  if (!marked) return

  const company = String(marked.company ?? '보험사').trim() || '보험사'
  const reason =
    String(marked.reason ?? '').trim() ||
    (unknownExpired ? '팩스 발송 결과를 확인하지 못했습니다.' : '팩스 전송에 실패했습니다.')
  const message = `[${company}] 청구서 팩스 발송 실패: ${reason}`
  const path = claimCaseDetailPath(Number(marked.case_id))
  const fullMessage = `${message} (${path})`

  await safeQuery(
    db,
    `
    INSERT INTO notifications (
      user_id, ga_id, team_id, type, reference_id, message,
      customer_id, customer_name, target_date, claim_request_id, special_date_id
    )
    VALUES ($1, $2, NULL, $3, $4, $5, NULL, NULL, NULL, NULL, NULL)
    `,
    [
      String(marked.actor),
      Number(marked.ga_id),
      USER_NOTIFICATION_TYPES.FAX_SEND_FAILED,
      String(marked.id),
      fullMessage,
    ],
  )
}