import { addDaysToDateOnly, formatDateOnly, getKstDateString } from '../../shared/dateTimeKst.js'
import { computeNextAnnualOccurrence } from '../../shared/annualOccurrenceDate.js'
import { CUSTOMER_ALERT_DATE_LABEL } from '../../shared/customerAlertDateCopy.js'
import { USER_NOTIFICATION_TYPES } from '../notifications/userNotificationTypes.js'
import { buildCustomerNextAgeDateSql } from '../lib/customerNextAgeDateSql.js'
import {
  DEFAULT_NOTIFICATION_DAYS_BEFORE,
  getDefaultUserNotificationSettings,
  getUserNotificationSettings,
} from './userNotificationSettingsService.js'

export const INSURANCE_AGE_NOTIFICATION_WINDOW_DAYS = DEFAULT_NOTIFICATION_DAYS_BEFORE

/**
 * @param {string | Date | null | undefined} value
 * @returns {string} YYYY-MM-DD or empty
 */
export function toDateOnlyString(value) {
  if (value instanceof Date) {
    return getKstDateString(value)
  }
  return formatDateOnly(value)
}

/**
 * @param {string} dateOnly YYYY-MM-DD
 * @param {string} startDateOnly YYYY-MM-DD
 * @param {string} endDateOnly YYYY-MM-DD
 * @returns {boolean}
 */
export function isDateWithinInclusiveRange(dateOnly, startDateOnly, endDateOnly) {
  const date = toDateOnlyString(dateOnly)
  const start = toDateOnlyString(startDateOnly)
  const end = toDateOnlyString(endDateOnly)
  if (!date || !start || !end) {
    return false
  }
  return date >= start && date <= end
}

/**
 * @param {string} targetDate YYYY-MM-DD
 * @param {string} [today] YYYY-MM-DD
 * @param {number} [windowDays]
 * @returns {boolean}
 */
export function isDueWithinDaysWindow(
  targetDate,
  today = getKstDateString(),
  windowDays = DEFAULT_NOTIFICATION_DAYS_BEFORE,
) {
  if (!Number.isInteger(windowDays) || windowDays < 0) {
    return false
  }
  const upperBound = addDaysToDateOnly(today, windowDays)
  if (!upperBound) {
    return false
  }
  return isDateWithinInclusiveRange(targetDate, today, upperBound)
}

/**
 * @param {string} expiryDate YYYY-MM-DD
 * @param {string} [today] YYYY-MM-DD
 * @param {number} [windowDays]
 * @returns {boolean}
 */
export function isCarExpiryDueForNotification(
  expiryDate,
  today = getKstDateString(),
  windowDays = DEFAULT_NOTIFICATION_DAYS_BEFORE,
) {
  return isDueWithinDaysWindow(expiryDate, today, windowDays)
}

/**
 * @param {string} nextAgeDate YYYY-MM-DD
 * @param {string} [today] YYYY-MM-DD
 * @param {number} [windowDays]
 * @returns {boolean}
 */
export function isInsuranceAgeDueForNotification(
  nextAgeDate,
  today = getKstDateString(),
  windowDays = INSURANCE_AGE_NOTIFICATION_WINDOW_DAYS,
) {
  return isDueWithinDaysWindow(nextAgeDate, today, windowDays)
}

/**
 * @param {string} occurrenceDate YYYY-MM-DD
 * @param {string} [today]
 * @param {number} [windowDays]
 */
export function isSpecialDateDueForNotification(
  occurrenceDate,
  today = getKstDateString(),
  windowDays = DEFAULT_NOTIFICATION_DAYS_BEFORE,
) {
  return isDueWithinDaysWindow(occurrenceDate, today, windowDays)
}

/**
 * @param {string} dateStr YYYY-MM-DD
 * @param {number} months
 * @returns {string}
 */
export function addMonthsToDateOnly(dateStr, months) {
  const parts = String(dateStr ?? '').trim().split('-')
  if (parts.length !== 3) {
    return ''
  }
  const y = Number(parts[0])
  const m = Number(parts[1])
  const d = Number(parts[2])
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return ''
  }
  let monthIndex = m - 1 + months
  let year = y + Math.floor(monthIndex / 12)
  monthIndex = ((monthIndex % 12) + 12) % 12
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const day = Math.min(d, daysInMonth)
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * @param {Date} [date]
 * @returns {Date}
 */
export function getKstEndOfDayDate(date = new Date()) {
  const dateStr = getKstDateString(date)
  return new Date(`${dateStr}T23:59:59.999+09:00`)
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {string} userId
 * @param {number} gaId
 * @param {string} type
 * @param {string} today
 * @param {string | null} upperBound null이면 해당 type 전체 dismiss
 */
export async function retireOutOfWindowNotificationsByType(
  db,
  safeQueryExec,
  userId,
  gaId,
  type,
  today,
  upperBound,
) {
  if (!today) {
    return 0
  }
  if (upperBound == null) {
    const result = await safeQueryExec(
      db,
      `
      UPDATE notifications
      SET is_dismissed = true,
          is_read = true,
          confirmed_at = COALESCE(confirmed_at, NOW())
      WHERE user_id = $1
        AND ga_id = $2
        AND type = $3
        AND is_dismissed = false
      `,
      [userId, gaId, type],
    )
    return result.rowCount ?? 0
  }
  const result = await safeQueryExec(
    db,
    `
    UPDATE notifications
    SET is_dismissed = true,
        is_read = true,
        confirmed_at = COALESCE(confirmed_at, NOW())
    WHERE user_id = $1
      AND ga_id = $2
      AND type = $3
      AND is_dismissed = false
      AND (
        target_date IS NULL
        OR target_date < $4::date
        OR target_date > $5::date
      )
    `,
    [userId, gaId, type, today, upperBound],
  )
  return result.rowCount ?? 0
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {string} userId
 * @param {number} gaId
 * @param {string} [today]
 * @param {string} [upperBound]
 */
export async function retireOutOfWindowInsuranceAgeNotifications(
  db,
  safeQueryExec,
  userId,
  gaId,
  today = getKstDateString(),
  upperBound = addDaysToDateOnly(today, INSURANCE_AGE_NOTIFICATION_WINDOW_DAYS),
) {
  return retireOutOfWindowNotificationsByType(
    db,
    safeQueryExec,
    userId,
    gaId,
    USER_NOTIFICATION_TYPES.INSURANCE_AGE_DATE,
    today,
    upperBound,
  )
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {string} userId
 * @param {number} gaId
 */
export async function syncDueUserNotifications(db, safeQueryExec, userId, gaId) {
  const today = getKstDateString()
  if (!today) {
    return
  }

  const settings = await getUserNotificationSettings(db, userId, gaId, safeQueryExec).catch(() =>
    getDefaultUserNotificationSettings(),
  )

  await syncCarExpiryNotifications(db, safeQueryExec, userId, gaId, today, settings.carExpiry)
  await syncInsuranceAgeNotifications(db, safeQueryExec, userId, gaId, today, settings.insuranceAge)
  await syncSpecialDateNotifications(db, safeQueryExec, userId, gaId, today, settings.specialDate)

  if (!settings.claimRequest.enabled) {
    await retireOutOfWindowNotificationsByType(
      db,
      safeQueryExec,
      userId,
      gaId,
      USER_NOTIFICATION_TYPES.CLAIM_REQUEST_RECEIVED,
      today,
      null,
    )
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {string} userId
 * @param {number} gaId
 * @param {string} today
 * @param {{ enabled: boolean, daysBefore: number }} setting
 */
async function syncCarExpiryNotifications(db, safeQueryExec, userId, gaId, today, setting) {
  if (!setting.enabled) {
    await retireOutOfWindowNotificationsByType(
      db,
      safeQueryExec,
      userId,
      gaId,
      USER_NOTIFICATION_TYPES.CAR_EXPIRY,
      today,
      null,
    )
    return
  }

  const upperBound = addDaysToDateOnly(today, setting.daysBefore)
  if (!upperBound) {
    return
  }
  await retireOutOfWindowNotificationsByType(
    db,
    safeQueryExec,
    userId,
    gaId,
    USER_NOTIFICATION_TYPES.CAR_EXPIRY,
    today,
    upperBound,
  )

  let carRows
  try {
    carRows = await safeQueryExec(
      db,
      `
      SELECT DISTINCT c.id AS customer_id, c.name AS customer_name, target.renewal_date
      FROM customers c
      INNER JOIN LATERAL (
        SELECT COALESCE(cc.renewal_date, c.renewal_date) AS renewal_date
        FROM customer_cars cc
        WHERE cc.customer_id = c.id
          AND cc.renewal_date IS NOT NULL
        ORDER BY cc.is_primary DESC, cc.id ASC
        LIMIT 1
      ) target ON TRUE
      WHERE c.ga_id = $1
        AND c.deleted_at IS NULL
        AND COALESCE(c.owner_user_id, c.user_id) = $2
        AND target.renewal_date >= $3::date
        AND target.renewal_date <= $4::date
      `,
      [gaId, userId, today, upperBound],
    )
  } catch (error) {
    console.error('[userNotificationService] car expiry sync query failed; falling back to customers.renewal_date', error)
    try {
      carRows = await safeQueryExec(
        db,
        `
        SELECT c.id AS customer_id, c.name AS customer_name, c.renewal_date
        FROM customers c
        WHERE c.ga_id = $1
          AND c.deleted_at IS NULL
          AND COALESCE(c.owner_user_id, c.user_id) = $2
          AND c.renewal_date >= $3::date
          AND c.renewal_date <= $4::date
        `,
        [gaId, userId, today, upperBound],
      )
    } catch (fallbackError) {
      console.error('[userNotificationService] car expiry fallback query failed', fallbackError)
      carRows = { rows: [] }
    }
  }

  for (const row of carRows.rows) {
    const customerName = String(row.customer_name ?? '').trim() || '고객'
    const renewalDate = toDateOnlyString(row.renewal_date)
    if (!renewalDate) {
      continue
    }
    try {
      await upsertUserNotification(db, safeQueryExec, {
        userId,
        gaId,
        type: USER_NOTIFICATION_TYPES.CAR_EXPIRY,
        customerId: Number(row.customer_id),
        customerName,
        targetDate: renewalDate,
        claimRequestId: null,
        specialDateId: null,
        message: `${customerName} 고객님의 자동차보험 만기일이 다가왔습니다. 만기일: ${renewalDate}`,
        referenceId: String(row.customer_id),
      })
    } catch (error) {
      console.error('[userNotificationService] car expiry notification upsert failed', {
        userId,
        customerId: row.customer_id,
        error,
      })
    }
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {string} userId
 * @param {number} gaId
 * @param {string} today
 * @param {{ enabled: boolean, daysBefore: number }} setting
 */
async function syncInsuranceAgeNotifications(db, safeQueryExec, userId, gaId, today, setting) {
  if (!setting.enabled) {
    await retireOutOfWindowNotificationsByType(
      db,
      safeQueryExec,
      userId,
      gaId,
      USER_NOTIFICATION_TYPES.INSURANCE_AGE_DATE,
      today,
      null,
    )
    return
  }

  const upperBound = addDaysToDateOnly(today, setting.daysBefore)
  if (!upperBound) {
    return
  }
  await retireOutOfWindowInsuranceAgeNotifications(db, safeQueryExec, userId, gaId, today, upperBound)

  const nextAgeExpr = buildCustomerNextAgeDateSql('c', '$3::date')
  let ageRows
  try {
    ageRows = await safeQueryExec(
      db,
      `
      SELECT c.id AS customer_id, c.name AS customer_name, ${nextAgeExpr} AS next_age_date
      FROM customers c
      WHERE c.ga_id = $1
        AND c.deleted_at IS NULL
        AND COALESCE(c.owner_user_id, c.user_id) = $2
        AND ${nextAgeExpr} IS NOT NULL
        AND ${nextAgeExpr} >= $3::date
        AND ${nextAgeExpr} <= $4::date
      `,
      [gaId, userId, today, upperBound],
    )
  } catch (error) {
    console.error('[userNotificationService] insurance age sync query failed', error)
    ageRows = { rows: [] }
  }

  for (const row of ageRows.rows) {
    const customerName = String(row.customer_name ?? '').trim() || '고객'
    const targetDate = toDateOnlyString(row.next_age_date)
    if (!targetDate) {
      continue
    }
    try {
      await upsertUserNotification(db, safeQueryExec, {
        userId,
        gaId,
        type: USER_NOTIFICATION_TYPES.INSURANCE_AGE_DATE,
        customerId: Number(row.customer_id),
        customerName,
        targetDate,
        claimRequestId: null,
        specialDateId: null,
        message: `${customerName} 고객님의 상령일이 다가왔습니다. 상령일: ${targetDate}`,
        referenceId: String(row.customer_id),
      })
    } catch (error) {
      console.error('[userNotificationService] insurance age notification upsert failed', {
        userId,
        customerId: row.customer_id,
        error,
      })
    }
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {string} userId
 * @param {number} gaId
 * @param {string} today
 * @param {{ enabled: boolean, daysBefore: number }} setting
 */
async function syncSpecialDateNotifications(db, safeQueryExec, userId, gaId, today, setting) {
  if (!setting.enabled) {
    await retireOutOfWindowNotificationsByType(
      db,
      safeQueryExec,
      userId,
      gaId,
      USER_NOTIFICATION_TYPES.SPECIAL_DATE,
      today,
      null,
    )
    return
  }

  const upperBound = addDaysToDateOnly(today, setting.daysBefore)
  if (!upperBound) {
    return
  }
  await retireOutOfWindowNotificationsByType(
    db,
    safeQueryExec,
    userId,
    gaId,
    USER_NOTIFICATION_TYPES.SPECIAL_DATE,
    today,
    upperBound,
  )

  let specialRows
  try {
    specialRows = await safeQueryExec(
      db,
      `
      SELECT
        sd.id AS special_date_id,
        sd.title,
        sd.purpose_type,
        sd.date_value,
        c.id AS customer_id,
        c.name AS customer_name
      FROM customer_special_dates sd
      INNER JOIN customers c ON c.id = sd.customer_id
      WHERE sd.ga_id = $1
        AND sd.deleted_at IS NULL
        AND c.ga_id = $1
        AND c.deleted_at IS NULL
        AND COALESCE(c.owner_user_id, c.user_id) = $2
      `,
      [gaId, userId],
    )
  } catch (error) {
    console.error('[userNotificationService] special date sync query failed', error)
    specialRows = { rows: [] }
  }

  for (const row of specialRows.rows) {
    let occurrence = ''
    if (row.date_value instanceof Date) {
      occurrence = row.date_value.toISOString().slice(0, 10)
    } else if (row.date_value) {
      occurrence = String(row.date_value).slice(0, 10)
    }
    if (!occurrence || !isSpecialDateDueForNotification(occurrence, today, setting.daysBefore)) {
      continue
    }
    const customerName = String(row.customer_name ?? '').trim() || '고객'
    const title = String(row.title ?? '').trim() || CUSTOMER_ALERT_DATE_LABEL
    const specialDateId = Number(row.special_date_id)
    if (!Number.isInteger(specialDateId) || specialDateId < 1) {
      continue
    }
    try {
      await upsertUserNotification(db, safeQueryExec, {
        userId,
        gaId,
        type: USER_NOTIFICATION_TYPES.SPECIAL_DATE,
        customerId: Number(row.customer_id),
        customerName: `${customerName} · ${title}`,
        targetDate: occurrence,
        claimRequestId: null,
        specialDateId,
        message: `${customerName} 고객의 「${title}」 ${CUSTOMER_ALERT_DATE_LABEL}이 다가왔습니다.`,
        referenceId: String(specialDateId),
      })
    } catch (error) {
      console.error('[userNotificationService] special date notification upsert failed', {
        userId,
        customerId: row.customer_id,
        specialDateId,
        error,
      })
    }
  }
}

/**
 * @param {object} input
 */
export async function createClaimRequestReceivedNotification(db, safeQueryExec, input) {
  const userId = String(input.ownerUserId ?? '').trim()
  const gaId = Number(input.gaId)
  const customerId = Number(input.customerId)
  const claimRequestId = Number(input.claimRequestId)
  if (!userId || !Number.isInteger(gaId) || gaId < 1 || !Number.isInteger(customerId) || customerId < 1) {
    return null
  }
  if (!Number.isInteger(claimRequestId) || claimRequestId < 1) {
    return null
  }

  // In-app notification row is always created (SSOT). Push delivery is gated separately.
  const customerName = String(input.customerName ?? '').trim() || '고객'
  const hasFiles = Boolean(input.hasFiles)
  const message = hasFiles
    ? `${customerName} 고객이 청구 파일을 등록했습니다.`
    : `${customerName} 고객이 청구 내용을 등록했습니다.`
  return upsertUserNotification(db, safeQueryExec, {
    userId,
    gaId,
    type: USER_NOTIFICATION_TYPES.CLAIM_REQUEST_RECEIVED,
    customerId,
    customerName,
    targetDate: null,
    claimRequestId,
    specialDateId: null,
    message,
    referenceId: String(claimRequestId),
  })
}

/**
 * Invite/external customer registration → in-app notification center.
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {object} input
 */
/**
 * 소식지 게시 → in-app notification center.
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {object} input
 */
export async function createNewsletterPublishedNotification(db, safeQueryExec, input) {
  const userId = String(input.recipientUserId ?? '').trim()
  const gaId = Number(input.gaId)
  const newsletterId = String(input.newsletterId ?? '').trim()
  if (!userId || !Number.isInteger(gaId) || gaId < 1 || !newsletterId) {
    return null
  }

  const title = String(input.title ?? '').trim()
  const message = title ? `새 소식지: ${title}` : '새로운 소식지가 등록되었습니다.'
  return upsertUserNotification(db, safeQueryExec, {
    userId,
    gaId,
    type: USER_NOTIFICATION_TYPES.NEWSLETTER_PUBLISHED,
    customerId: null,
    customerName: null,
    targetDate: null,
    claimRequestId: null,
    specialDateId: null,
    message,
    referenceId: newsletterId,
  })
}

export async function createCustomerCreatedNotification(db, safeQueryExec, input) {
  const userId = String(input.ownerUserId ?? input.recipientUserId ?? '').trim()
  const gaId = Number(input.gaId)
  const customerId = Number(input.customerId)
  if (!userId || !Number.isInteger(gaId) || gaId < 1 || !Number.isInteger(customerId) || customerId < 1) {
    return null
  }

  const customerName = String(input.customerName ?? '').trim() || '고객'
  const message = `${customerName} 고객이 등록되었습니다.`
  return upsertUserNotification(db, safeQueryExec, {
    userId,
    gaId,
    type: USER_NOTIFICATION_TYPES.CUSTOMER_CREATED,
    customerId,
    customerName,
    targetDate: null,
    claimRequestId: null,
    specialDateId: null,
    message,
    referenceId: String(customerId),
  })
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {typeof import('../utils/dbSafeQuery.js').safeQuery} safeQueryExec
 * @param {object} input
 */
async function upsertUserNotification(db, safeQueryExec, input) {
  const normalizedTargetDate = input.targetDate ? toDateOnlyString(input.targetDate) : null
  if (input.targetDate && !normalizedTargetDate) {
    return null
  }

  const params = [
    input.userId,
    input.gaId,
    input.type,
    input.referenceId ?? null,
    input.message,
    input.customerId ?? null,
    input.customerName ?? null,
    normalizedTargetDate,
    input.claimRequestId ?? null,
    input.specialDateId ?? null,
  ]

  if (input.type === USER_NOTIFICATION_TYPES.CLAIM_REQUEST_RECEIVED) {
    const r = await safeQueryExec(
      db,
      `
      INSERT INTO notifications (
        user_id, ga_id, team_id, type, reference_id, message,
        customer_id, customer_name, target_date, claim_request_id, special_date_id
      )
      VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (user_id, ga_id, type, claim_request_id)
      WHERE type = 'claim_request_received' AND claim_request_id IS NOT NULL
      DO NOTHING
      RETURNING id
      `,
      params,
    )
    return r.rows[0]?.id ?? null
  }

  if (input.type === USER_NOTIFICATION_TYPES.CUSTOMER_CREATED) {
    const r = await safeQueryExec(
      db,
      `
      INSERT INTO notifications (
        user_id, ga_id, team_id, type, reference_id, message,
        customer_id, customer_name, target_date, claim_request_id, special_date_id
      )
      VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (user_id, ga_id, type, customer_id)
      WHERE type = 'customer_created' AND customer_id IS NOT NULL
      DO NOTHING
      RETURNING id
      `,
      params,
    )
    return r.rows[0]?.id ?? null
  }

  if (input.type === USER_NOTIFICATION_TYPES.NEWSLETTER_PUBLISHED) {
    const r = await safeQueryExec(
      db,
      `
      INSERT INTO notifications (
        user_id, ga_id, team_id, type, reference_id, message,
        customer_id, customer_name, target_date, claim_request_id, special_date_id
      )
      VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (user_id, ga_id, type, reference_id)
      WHERE type = 'newsletter_published' AND reference_id IS NOT NULL
      DO NOTHING
      RETURNING id
      `,
      params,
    )
    return r.rows[0]?.id ?? null
  }

  if (input.type === USER_NOTIFICATION_TYPES.SPECIAL_DATE) {
    const r = await safeQueryExec(
      db,
      `
      INSERT INTO notifications (
        user_id, ga_id, team_id, type, reference_id, message,
        customer_id, customer_name, target_date, claim_request_id, special_date_id
      )
      VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (user_id, ga_id, type, special_date_id, target_date)
      WHERE type = 'special_date'
        AND special_date_id IS NOT NULL
        AND target_date IS NOT NULL
      DO NOTHING
      RETURNING id
      `,
      params,
    )
    return r.rows[0]?.id ?? null
  }

  const r = await safeQueryExec(
    db,
    `
    INSERT INTO notifications (
      user_id, ga_id, team_id, type, reference_id, message,
      customer_id, customer_name, target_date, claim_request_id, special_date_id
    )
    VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (user_id, ga_id, type, customer_id, target_date)
    WHERE type IN ('car_expiry', 'insurance_age_date')
      AND customer_id IS NOT NULL
      AND target_date IS NOT NULL
    DO NOTHING
    RETURNING id
    `,
    params,
  )
  return r.rows[0]?.id ?? null
}

/**
 * @param {import('pg').QueryResultRow} row
 */
export function mapUserNotificationRow(row) {
  return {
    id: String(row.id),
    userId: String(row.user_id ?? ''),
    gaId: Number(row.ga_id),
    teamId: row.team_id != null ? String(row.team_id) : null,
    type: String(row.type ?? ''),
    referenceId: row.reference_id != null ? String(row.reference_id) : null,
    message: String(row.message ?? ''),
    isRead: Boolean(row.is_read),
    isDismissed: Boolean(row.is_dismissed),
    customerId: row.customer_id != null ? Number(row.customer_id) : null,
    customerName: row.customer_name != null ? String(row.customer_name) : null,
    targetDate: row.target_date != null ? toDateOnlyString(row.target_date) || null : null,
    claimRequestId: row.claim_request_id != null ? Number(row.claim_request_id) : null,
    specialDateId: row.special_date_id != null ? Number(row.special_date_id) : null,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at ?? null,
  }
}
