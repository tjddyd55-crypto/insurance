import { estimateSmsByteLength, resolveMessageType } from './smsMessageUtils.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number} ruleId
 */
export async function listAiRecurringOccurrencesForRule(executor, scope, ruleId) {
  const id = Number(ruleId)
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('sms_ai_recurring_invalid_id')
    err.status = 400
    throw err
  }

  const ruleCheck = await systemQuery(
    executor,
    `
    SELECT id FROM sms_automation_rules
    WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND trigger_type = 'AI_RECURRING'
    LIMIT 1
    `,
    [id, scope.tenantId, scope.userId],
  )
  if (!ruleCheck.rowCount) {
    const err = new Error('sms_ai_recurring_rule_not_found')
    err.status = 404
    err.publicMessage = '규칙을 찾을 수 없습니다.'
    throw err
  }

  const r = await systemQuery(
    executor,
    `
    SELECT o.*,
           run.status AS run_status,
           run.run_mode,
           run.total_count,
           run.sendable_count,
           run.excluded_count,
           run.success_count,
           run.failed_count,
           run.skipped_duplicate_count
    FROM sms_ai_recurring_occurrences o
    LEFT JOIN sms_automation_runs run ON run.id = o.run_id
    WHERE o.rule_id = $1 AND o.tenant_id = $2 AND o.user_id = $3
    ORDER BY o.scheduled_at DESC, o.id DESC
    LIMIT 200
    `,
    [id, scope.tenantId, scope.userId],
  )

  const rows = []
  for (const row of r.rows) {
    const runId = row.run_id != null ? Number(row.run_id) : null
    let runCounts = null
    if (runId) {
      const agg = await systemQuery(
        executor,
        `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE send_status = 'EXCLUDED')::int AS excluded,
          COUNT(*) FILTER (WHERE send_status = 'SENT')::int AS sent,
          COUNT(*) FILTER (WHERE send_status = 'SIMULATED')::int AS simulated,
          COUNT(*) FILTER (WHERE send_status IN ('SENT', 'SIMULATED'))::int AS success,
          COUNT(*) FILTER (WHERE send_status = 'FAILED')::int AS failed,
          COUNT(*) FILTER (WHERE send_status = 'SKIPPED_DUPLICATE')::int AS skipped_duplicate
        FROM sms_automation_run_items
        WHERE run_id = $1
        `,
        [runId],
      )
      const a = agg.rows[0] ?? {}
      runCounts = {
        total: Number(row.total_count ?? a.total ?? 0),
        sendable: Number(row.sendable_count ?? Math.max(0, Number(a.total) - Number(a.excluded))),
        excluded: Number(row.excluded_count ?? a.excluded ?? 0),
        success: Number(row.success_count ?? a.success ?? 0),
        failed: Number(row.failed_count ?? a.failed ?? 0),
        simulated: Number(a.simulated ?? 0),
        skippedDuplicate: Number(row.skipped_duplicate_count ?? a.skipped_duplicate ?? 0),
      }
    }

    const body = String(row.message_body ?? '')
    const messageType = body ? resolveMessageType(body) : null
  const byteLength = body ? estimateSmsByteLength(body) : 0

    const meta = row.occurrence_meta && typeof row.occurrence_meta === 'object' ? row.occurrence_meta : {}
    const isSimulated = String(row.run_mode ?? '') !== 'REAL_SEND' && runId != null
    rows.push({
      id: Number(row.id),
      ruleName: meta.ruleName ?? null,
      scheduledAt: new Date(row.scheduled_at).toISOString(),
      executedAt: row.executed_at ? new Date(row.executed_at).toISOString() : null,
      targetType: meta.targetType ?? null,
      targetGroup: meta.targetGroup ?? null,
      matchedCount: meta.matchedCount ?? null,
      sendableCount: meta.sendableCount ?? runCounts?.sendable ?? null,
      excludedCount: meta.excludedCount ?? runCounts?.excluded ?? null,
      excludedReasons: meta.excludedReasons ?? null,
      keywordsUsed: row.keywords_used ?? [],
      messageBody: body,
      aiStatus: String(row.ai_status),
      failureReason: row.failure_reason ?? null,
      reviewReason: row.review_reason ?? null,
      approvalStatus: String(row.approval_status),
      runId,
      runStatus: row.run_status ?? null,
      runMode: row.run_mode ?? null,
      runOutcomeLabel: isSimulated ? '시뮬레이션' : meta.outcomeLabel ?? (runId ? '발송 완료' : null),
      runCounts,
      messageType,
      byteLength,
      estimatedCostUnits: runCounts?.success ?? null,
      referenceSourceIds: row.reference_source_ids ?? [],
      referenceSources: row.reference_sources ?? [],
      occurrenceMeta: meta,
    })
  }

  return rows
}