import { systemQuery } from '../utils/dbSafeQuery.js'

export async function tryInsertAiRecurringOccurrence(executor, input) {
  try {
    const ins = await systemQuery(
      executor,
      `
      INSERT INTO sms_ai_recurring_occurrences (
        tenant_id, ga_id, user_id, rule_id,
        scheduled_at, trigger_instance_key, occurrence_index,
        keywords_used, message_body, ai_status, approval_status,
        reference_source_ids, failure_reason
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT (rule_id, trigger_instance_key) DO NOTHING
      RETURNING *
      `,
      [
        input.tenantId,
        input.gaId ?? null,
        input.userId,
        input.ruleId,
        input.scheduledAt,
        input.triggerInstanceKey,
        input.occurrenceIndex ?? 0,
        input.keywordsUsed ?? [],
        input.messageBody ?? '',
        input.aiStatus ?? 'PENDING',
        input.approvalStatus ?? 'NONE',
        input.referenceSourceIds ?? [],
        input.failureReason ?? null,
      ],
    )
    if (ins.rowCount === 0) {
      return { inserted: false, row: null }
    }
    return { inserted: true, row: ins.rows[0] }
  } catch (e) {
    if (String(e?.code) === '23505') {
      return { inserted: false, row: null }
    }
    throw e
  }
}

export async function updateAiRecurringOccurrence(executor, occurrenceId, patch) {
  await systemQuery(
    executor,
    `
    UPDATE sms_ai_recurring_occurrences
    SET message_body = COALESCE($2, message_body),
        ai_status = COALESCE($3, ai_status),
        approval_status = COALESCE($4, approval_status),
        run_id = COALESCE($5, run_id),
        failure_reason = COALESCE($6, failure_reason),
        keywords_used = COALESCE($7, keywords_used),
        reference_source_ids = COALESCE($8, reference_source_ids),
        review_reason = COALESCE($9, review_reason),
        reference_sources = COALESCE($10, reference_sources),
        executed_at = COALESCE($11, executed_at),
        occurrence_meta = COALESCE($12, occurrence_meta),
        updated_at = NOW()
    WHERE id = $1
    `,
    [
      occurrenceId,
      patch.messageBody ?? null,
      patch.aiStatus ?? null,
      patch.approvalStatus ?? null,
      patch.runId ?? null,
      patch.failureReason ?? null,
      patch.keywordsUsed ?? null,
      patch.referenceSourceIds ?? null,
      patch.reviewReason ?? null,
      patch.referenceSources != null ? JSON.stringify(patch.referenceSources) : null,
      patch.executedAt ?? null,
      patch.occurrenceMeta != null ? JSON.stringify(patch.occurrenceMeta) : null,
    ],
  )
}

export async function getAiRecurringOccurrenceByKey(executor, ruleId, triggerInstanceKey) {
  const r = await systemQuery(
    executor,
    `
    SELECT *
    FROM sms_ai_recurring_occurrences
    WHERE rule_id = $1 AND trigger_instance_key = $2
    LIMIT 1
    `,
    [ruleId, triggerInstanceKey],
  )
  return r.rows[0] ?? null
}

export async function listRecentAiRecurringBodies(executor, ruleId, limit = 5) {
  const r = await systemQuery(
    executor,
    `
    SELECT message_body
    FROM sms_ai_recurring_occurrences
    WHERE rule_id = $1 AND ai_status = 'GENERATED'
    ORDER BY scheduled_at DESC
    LIMIT $2
    `,
    [ruleId, limit],
  )
  return r.rows.map((row) => String(row.message_body ?? ''))
}