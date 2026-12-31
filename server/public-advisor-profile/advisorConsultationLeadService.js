import { USER_NOTIFICATION_TYPES } from '../notifications/userNotificationTypes.js'
import { PUSH_EVENT_TYPES, normalizeConsultationLeadId } from '../lib/notifications/notificationTarget.js'
import { systemQuery } from '../utils/dbSafeQuery.js'

const CHECKED_STATUS_SQL = `LOWER(TRIM(status)) IN ('checked', 'completed')`
const NEW_STATUS_SQL = `NOT (${CHECKED_STATUS_SQL})`

/** DB에 남아 있을 수 있는 레거시 값 포함(읽기 전용). */
export const ADVISOR_CONSULTATION_LEAD_LEGACY_STATUSES = ['completed']

/** API 쓰기·필터에 허용하는 상태. */
export const ADVISOR_CONSULTATION_LEAD_WRITE_STATUSES = ['new', 'checked']

/**
 * 화면·API 응답용 정규화. 레거시 `completed` → `checked`, 그 외 비정상 → `new`.
 * @param {unknown} raw
 * @returns {'new' | 'checked'}
 */
export function normalizeAdvisorConsultationLeadStatus(raw) {
  const s = String(raw ?? '').trim().toLowerCase()
  if (s === 'completed' || s === 'checked') return 'checked'
  if (s === 'new') return 'new'
  return 'new'
}

/**
 * 쓰기용 엄격 검증. `new` · `checked` 만 저장. 레거시 클라이언트의 `completed` 는 `checked` 로 매핑.
 * @param {unknown} raw
 * @returns {'new' | 'checked' | null}
 */
export function parseAdvisorConsultationLeadStatus(raw) {
  if (typeof raw !== 'string') return null
  if (raw === 'completed') return 'checked'
  if (ADVISOR_CONSULTATION_LEAD_WRITE_STATUSES.includes(raw)) return /** @type {'new' | 'checked'} */ (raw)
  return null
}

/**
 * 목록 필터 쿼리 파라미터.
 * @param {unknown} raw
 * @returns {'new' | 'checked' | null | 'invalid'}
 */
export function parseAdvisorConsultationLeadListFilter(raw) {
  if (raw == null || raw === '' || raw === 'all') return null
  if (raw === 'new' || raw === 'checked') return raw
  return 'invalid'
}

function mapLeadRow(row) {
  if (!row) return null
  const status = normalizeAdvisorConsultationLeadStatus(row.status)
  return {
    id: String(row.id),
    advisorUserId: String(row.advisor_user_id),
    visitorName: String(row.visitor_name ?? ''),
    phoneNormalized: String(row.phone_normalized ?? ''),
    phoneDisplay: String(row.phone_display ?? ''),
    message: String(row.message ?? ''),
    contactChannel: String(row.contact_channel ?? ''),
    privacyConsent: Boolean(row.privacy_consent),
    privacyConsentAt: row.privacy_consent_at ? new Date(row.privacy_consent_at).toISOString() : null,
    privacyPolicyVersion: String(row.privacy_policy_version ?? ''),
    status,
    checkedAt: row.checked_at ? new Date(row.checked_at).toISOString() : null,
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  }
}

function statusWhereClause(filter) {
  if (filter === 'new') {
    return { sql: NEW_STATUS_SQL, values: [] }
  }
  if (filter === 'checked') {
    return { sql: CHECKED_STATUS_SQL, values: [] }
  }
  return { sql: 'TRUE', values: [] }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} advisorUserId
 * @param {'new' | 'checked' | null} [statusFilter]
 */
export async function listAdvisorConsultationLeadsForOwner(pool, advisorUserId, statusFilter = null) {
  const { sql: statusSql } = statusWhereClause(statusFilter)
  const r = await systemQuery(
    pool,
    `
    SELECT *
    FROM advisor_consultation_leads
    WHERE advisor_user_id = $1
      AND ${statusSql}
    ORDER BY created_at DESC
    LIMIT 200
    `,
    [advisorUserId],
  )
  return r.rows.map(mapLeadRow)
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} advisorUserId
 */
export async function countAdvisorConsultationLeadBuckets(pool, advisorUserId) {
  const r = await systemQuery(
    pool,
    `
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE ${NEW_STATUS_SQL})::int AS new_count,
      COUNT(*) FILTER (WHERE ${CHECKED_STATUS_SQL})::int AS checked_count
    FROM advisor_consultation_leads
    WHERE advisor_user_id = $1
    `,
    [advisorUserId],
  )
  const row = r.rows[0] ?? {}
  return {
    all: Number(row.total ?? 0),
    new: Number(row.new_count ?? 0),
    checked: Number(row.checked_count ?? 0),
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} advisorUserId
 */
export async function countNewAdvisorConsultationLeads(pool, advisorUserId) {
  const buckets = await countAdvisorConsultationLeadBuckets(pool, advisorUserId)
  return buckets.new
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} advisorUserId
 * @param {string} leadId
 */
export async function getAdvisorConsultationLeadForOwner(pool, advisorUserId, leadId) {
  const r = await systemQuery(
    pool,
    `
    SELECT *
    FROM advisor_consultation_leads
    WHERE id = $1 AND advisor_user_id = $2
    LIMIT 1
    `,
    [leadId, advisorUserId],
  )
  return mapLeadRow(r.rows[0])
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} advisorUserId
 * @param {string} leadId
 * @param {{ status?: string }} patch
 */
export async function patchAdvisorConsultationLeadForOwner(pool, advisorUserId, leadId, patch) {
  const status = patch.status == null ? null : parseAdvisorConsultationLeadStatus(patch.status)
  if (patch.status != null && !status) {
    return { ok: false, code: 'invalid_status' }
  }

  const sets = []
  const values = []
  let n = 1

  if (status) {
    sets.push(`status = $${n++}`)
    values.push(status)
    if (status === 'checked') {
      sets.push(`checked_at = COALESCE(checked_at, NOW())`)
    }
    if (status === 'new') {
      sets.push(`checked_at = NULL`)
      sets.push(`completed_at = NULL`)
    }
  }

  if (sets.length === 0) {
    return { ok: false, code: 'empty_patch' }
  }

  sets.push(`updated_at = NOW()`)
  values.push(leadId, advisorUserId)
  const idParam = n
  const userParam = n + 1

  const r = await systemQuery(
    pool,
    `
    UPDATE advisor_consultation_leads
    SET ${sets.join(', ')}
    WHERE id = $${idParam} AND advisor_user_id = $${userParam}
    RETURNING *
    `,
    values,
  )

  if (r.rowCount === 0) {
    return { ok: false, code: 'not_found' }
  }
  return { ok: true, lead: mapLeadRow(r.rows[0]) }
}

/**
 * @param {import('pg').Pool} pool
 * @param {string} advisorUserId
 * @param {string} leadId
 */
export async function deleteAdvisorConsultationLeadForOwner(pool, advisorUserId, leadId) {
  const notificationType = USER_NOTIFICATION_TYPES.ADVISOR_CONSULTATION_LEAD
  const pushEventType = PUSH_EVENT_TYPES.ADVISOR_CONSULTATION_LEAD

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const leadDelete = await client.query(
      `
      DELETE FROM advisor_consultation_leads
      WHERE id = $1 AND advisor_user_id = $2
      RETURNING id
      `,
      [leadId, advisorUserId],
    )
    if (leadDelete.rowCount === 0) {
      await client.query('ROLLBACK')
      return { ok: false, code: 'not_found' }
    }

    const canonicalLeadId = normalizeConsultationLeadId(leadDelete.rows[0].id)
    const canonicalPushDedupeKey = `advisor-consultation-lead:${canonicalLeadId}:${advisorUserId}`

    await client.query(
      `
      DELETE FROM notifications
      WHERE user_id = $1
        AND type = $2
        AND reference_id = $3
      `,
      [advisorUserId, notificationType, canonicalLeadId],
    )

    await client.query(
      `
      DELETE FROM notification_push_outbox
      WHERE recipient_user_id = $1
        AND event_type = $2
        AND dedupe_key = $3
      `,
      [advisorUserId, pushEventType, canonicalPushDedupeKey],
    )

    await client.query('COMMIT')
    return { ok: true }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}