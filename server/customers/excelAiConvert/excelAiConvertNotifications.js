import { USER_NOTIFICATION_TYPES } from '../../notifications/userNotificationTypes.js'
import { safeQuery } from '../../utils/dbSafeQuery.js'

/**
 * @param {import('pg').Pool} pool
 * @param {object} jobRow
 */
export async function notifyExcelAiConvertJobFinishedIfNeeded(pool, jobRow) {
  if (!pool || !jobRow?.job_id) {
    return
  }
  if (jobRow.notification_sent_at) {
    return
  }
  if (jobRow.status !== 'completed' && jobRow.status !== 'partial_failed') {
    return
  }

  const message =
    jobRow.status === 'partial_failed'
      ? '고객 엑셀 AI 변환이 일부 구간에서 실패했습니다. 내정보에서 실패 구간만 재시도해 주세요.'
      : '고객 엑셀 AI 변환이 완료되었습니다. 내정보에서 결과를 확인해 주세요.'

  const referenceId = `excel-ai-convert:${jobRow.job_id}`

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `UPDATE excel_ai_convert_jobs SET notification_sent_at = NOW(), updated_at = NOW()
       WHERE job_id = $1 AND notification_sent_at IS NULL
       RETURNING job_id`,
      [jobRow.job_id],
    )
    if (!rows[0]) {
      await client.query('ROLLBACK')
      return
    }
    await safeQuery(
      client,
      `INSERT INTO notifications (
        user_id, ga_id, team_id, type, reference_id, message,
        customer_id, customer_name, target_date, claim_request_id, special_date_id
      ) VALUES ($1, $2, NULL, $3, $4, $5, NULL, NULL, NULL, NULL, NULL)`,
      [
        String(jobRow.user_id),
        Number(jobRow.ga_id),
        USER_NOTIFICATION_TYPES.EXCEL_AI_CONVERT_DONE,
        referenceId,
        message,
      ],
    )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : 'unknown'
    console.error('[excel-ai-convert] notification_insert_failed', { jobId: jobRow.job_id, code })
  } finally {
    client.release()
  }
}