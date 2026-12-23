import { getKstDateString } from '../../shared/dateTimeKst.js'
import { addDaysYmd, seoulYmd } from '../lib/seoulCalendarDate.js'
import { safeQuery, systemQuery } from '../utils/dbSafeQuery.js'
import { buildCustomerListWhereExtras } from '../lib/customerConsultationListQuery.js'
import { resolveCustomerVisibilitySqlForSelect } from '../lib/customerRowVisibilitySql.js'
import {
  buildClaimCaseScopeWhere,
  buildClaimRequestScopeWhere,
} from '../insurance-claim/claimRequestAccessScope.js'
import { countUnassignedCompanyClaimDrafts } from '../insurance-claim/repository/insuranceClaimCaseRepo.js'
import { countClaimRequests } from '../insurance-claim/repository/insuranceClaimRequestRepo.js'
import { countScheduledMessages } from '../sms/smsScheduledMessageService.js'
import { loadReminderSourceRows } from '../reminders/reminderQuery.js'
import { assembleReminderEvents } from '../reminders/reminderEvents.js'
import { loadScheduleEvents } from '../schedule/scheduleQuery.js'
import {
  READABLE_NEWSLETTER_BOARD_JOIN,
  readableNewsletterWhere,
} from '../newsletter-collections/newsletterReadableSources.js'
import {
  ADMIN_NOTICE_AUDIENCE_GA,
  ADMIN_NOTICE_AUDIENCE_GLOBAL,
} from '../admin-notices/adminNoticeScope.js'
import { getUserNotificationSettings } from '../services/userNotificationSettingsService.js'
import { buildNotificationUnreadCountQuery } from '../apis/notificationsApi.js'
import { resolveSmsAuthContext } from '../sms/smsScope.js'
import { workDashboardSectionsForRole } from './workDashboardScope.js'

const NEWSLETTER_PUBLISHED_AT_SQL = `NULLIF(TRIM(n.payload->>'publishedAt'), '')::timestamptz`

const INSURER_NEWS_DASHBOARD_TITLE_MAX = 60

/**
 * @param {{ title?: string | null, body_text?: string | null }} row
 */
export function insurerNewsDashboardTitleFromRow(row) {
  const title = String(row?.title ?? '').trim()
  if (title) return title
  const body = String(row?.body_text ?? '').trim()
  if (!body) return ''
  const lines = body.split(/\r?\n/)
  let firstLine = ''
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed) {
      firstLine = trimmed
      break
    }
  }
  if (!firstLine) return ''
  const collapsed = firstLine.replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''
  if (collapsed.length <= INSURER_NEWS_DASHBOARD_TITLE_MAX) return collapsed
  return `${collapsed.slice(0, INSURER_NEWS_DASHBOARD_TITLE_MAX)}…`
}

/**
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} fn
 */
async function sectionResult(key, fn) {
  try {
    const data = await fn()
    return { key, status: 'ok', data }
  } catch (error) {
    console.warn('[work-dashboard] section failed', { key, code: String(error?.code ?? 'unknown') })
    return { key, status: 'error', message: '불러오지 못했습니다.' }
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ userId: string, gaId: number, role: string, displayName: string }} scope
 * @param {import('express').Request} req
 */
export async function buildWorkDashboardSummary(pool, scope, req) {
  const today = getKstDateString(new Date())
  const flags = workDashboardSectionsForRole(scope.role)
  const tasks = []

  if (flags.statusCards) {
    tasks.push(
      sectionResult('todosToday', () => loadTodosToday(pool, scope, today)),
      sectionResult('scheduleToday', () => loadScheduleToday(pool, scope, req, today)),
      sectionResult('claimRequestsNew', () => countAgentClaimRequests(pool, scope.userId, 'requested')),
      sectionResult('unreadNewsletters', () => countUnreadNewsletterNotifications(pool, scope)),
    )
  }

  if (flags.customerStats) {
    tasks.push(sectionResult('customerStats', () => loadCustomerStats(pool, req, scope)))
  }

  if (flags.schedulePanels) {
    tasks.push(
      sectionResult('todayScheduleList', () => loadScheduleToday(pool, scope, req, today, 8)),
      sectionResult('todayTodosList', () => loadTodosTodayList(pool, scope, today, 8)),
    )
  }

  if (flags.claimPanels) {
    tasks.push(sectionResult('insuranceClaims', () => loadInsuranceClaimBuckets(pool, req, scope)))
  }

  if (flags.customerAlerts) {
    tasks.push(sectionResult('customerAlerts', () => loadCustomerAlerts(pool, req, scope, today)))
  }

  if (flags.insurerNews) {
    tasks.push(sectionResult('latestInsurerNews', () => loadLatestInsurerNews(pool, scope, 5)))
  }

  if (flags.gaNotices) {
    tasks.push(sectionResult('gaNotices', () => loadGaNotices(pool, scope, 5, today)))
  }

  if (flags.customerAppSms) {
    tasks.push(sectionResult('customerAppSms', () => loadCustomerAppSms(pool, scope, req)))
  }

  if (flags.consultations) {
    tasks.push(sectionResult('recentConsultations', () => loadRecentConsultations(pool, scope, 5)))
  }

  const settled = await Promise.all(tasks)
  /** @type {Record<string, { status: string, data?: unknown, message?: string }>} */
  const sections = {}
  for (const row of settled) {
    sections[row.key] =
      row.status === 'ok' ? { status: 'ok', data: row.data } : { status: 'error', message: row.message }
  }

  return {
    generatedAt: new Date().toISOString(),
    todayYmd: today,
    greetingDateLabel: formatGreetingDateLabel(today),
    userDisplayName: scope.displayName,
    role: scope.role,
    sectionFlags: flags,
    sections,
  }
}

function formatGreetingDateLabel(ymd) {
  const dt = new Date(`${ymd}T12:00:00+09:00`)
  const weekday = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'long' }).format(dt)
  const md = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }).format(dt)
  return `${md} ${weekday}`
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ userId: string, gaId: number }} scope
 * @param {string} today
 */
async function loadTodosToday(pool, scope, today) {
  const open = await systemQuery(
    pool,
    `
    SELECT COUNT(*)::int AS c
    FROM todos t
    WHERE t.ga_id = $1
      AND t.owner_user_id = $2
      AND t.status = 'pending'
      AND t.due_date = $3::date
    `,
    [scope.gaId, scope.userId, today],
  )
  const incomplete = await systemQuery(
    pool,
    `
    SELECT COUNT(*)::int AS c
    FROM todos t
    WHERE t.ga_id = $1
      AND t.owner_user_id = $2
      AND t.status = 'pending'
      AND t.due_date = $3::date
    `,
    [scope.gaId, scope.userId, today],
  )
  const overdue = await systemQuery(
    pool,
    `
    SELECT COUNT(*)::int AS c
    FROM todos t
    WHERE t.ga_id = $1
      AND t.owner_user_id = $2
      AND t.status = 'pending'
      AND t.due_date IS NOT NULL
      AND t.due_date < $3::date
    `,
    [scope.gaId, scope.userId, today],
  )
  return {
    todayCount: Number(open.rows[0]?.c ?? 0),
    incompleteCount: Number(incomplete.rows[0]?.c ?? 0),
    overdueCount: Number(overdue.rows[0]?.c ?? 0),
  }
}

async function loadTodosTodayList(pool, scope, today, limit) {
  const r = await systemQuery(
    pool,
    `
    SELECT t.id, t.title, t.due_date, t.due_time, t.status,
           COALESCE(c.name, t.metadata->>'customerName', '') AS customer_name
    FROM todos t
    LEFT JOIN customers c
      ON t.related_entity_type = 'customer'
     AND t.related_entity_id ~ '^[0-9]+$'
     AND c.id = t.related_entity_id::bigint
     AND c.ga_id = t.ga_id
    WHERE t.ga_id = $1
      AND t.owner_user_id = $2
      AND t.due_date = $3::date
    ORDER BY t.due_time NULLS LAST, t.created_at ASC
    LIMIT $4
    `,
    [scope.gaId, scope.userId, today, limit],
  )
  return {
    items: r.rows.map((row) => ({
      id: String(row.id),
      title: String(row.title ?? ''),
      dueTime: row.due_time ? String(row.due_time).slice(0, 5) : null,
      status: String(row.status ?? 'pending'),
      customerName: String(row.customer_name ?? '').trim() || null,
    })),
  }
}

function isAllDayScheduleStart(startAt, allDayFlag) {
  if (allDayFlag) {
    return true
  }
  const start = String(startAt ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(start)
}

function parseTimedScheduleStartMs(startAt) {
  const start = String(startAt ?? '').trim()
  if (!start || isAllDayScheduleStart(start, false)) {
    return null
  }
  const ms = new Date(start).getTime()
  return Number.isFinite(ms) ? ms : null
}

function formatKstHmFromMs(ms) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(new Date(ms))
    .replace(/\s/g, '')
}

/**
 * @param {Array<{ startAt?: string, allDay?: boolean }>} events
 * @param {string} todayYmd
 */
function resolveNextScheduleLabel(events, todayYmd) {
  const nowMs = Date.now()
  let nextTimedMs = null
  let hasAllDayToday = false

  for (const ev of events) {
    const allDay = isAllDayScheduleStart(ev.startAt, Boolean(ev.allDay))
    if (allDay) {
      if (String(ev.startAt ?? '').slice(0, 10) === todayYmd) {
        hasAllDayToday = true
      }
      continue
    }
    const startMs = parseTimedScheduleStartMs(ev.startAt)
    if (startMs == null || startMs < nowMs) {
      continue
    }
    if (nextTimedMs == null || startMs < nextTimedMs) {
      nextTimedMs = startMs
    }
  }

  if (nextTimedMs != null) {
    return formatKstHmFromMs(nextTimedMs)
  }
  return hasAllDayToday ? '종일' : null
}

async function loadScheduleToday(pool, scope, req, today, listLimit) {
  const payload = await loadScheduleEvents(pool, {
    userId: scope.userId,
    gaId: scope.gaId,
    fromYmd: today,
    toYmd: today,
    // 홈 오늘의 일정에서는 상령일 제외(자동차 만기·알림일은 유지)
    sources: ['google', 'onefc_todo', 'customer_alert', 'car_expiry'],
    viewer: req.user ?? {},
    todayYmd: today,
  })
  const events = Array.isArray(payload.events) ? payload.events : []
  const timed = events
    .filter((e) => e && typeof e === 'object')
    .slice()
    .sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)))
  const nextLabel = resolveNextScheduleLabel(timed, today)
  const result = {
    todayCount: timed.length,
    nextScheduleLabel: nextLabel,
  }
  if (listLimit != null) {
    result.items = timed.slice(0, listLimit).map((ev) => ({
      id: String(ev.id ?? ''),
      title: String(ev.title ?? ''),
      startAt: String(ev.startAt ?? ''),
      allDay: Boolean(ev.allDay),
      customerName: String(ev.customerName ?? '').trim() || null,
      status: String(ev.status ?? ''),
    }))
  }
  return result
}

async function countAgentClaimRequests(pool, agentId, status) {
  const r = await pool.query(
    `
    SELECT COUNT(*)::int AS c
    FROM customer_claim_requests r
    WHERE r.agent_id = $1
      AND ($2::text = '' OR r.status = $2)
    `,
    [agentId, status],
  )
  return { count: Number(r.rows[0]?.c ?? 0) }
}

async function countUnreadNewsletterNotifications(pool, scope) {
  const settings = await getUserNotificationSettings(pool, scope.userId, scope.gaId)
  const base = buildNotificationUnreadCountQuery(scope.userId, scope.gaId, settings)
  const r = await safeQuery(
    pool,
    base.sql.replace('is_read = false', "is_read = false AND type = 'newsletter_published'"),
    base.params,
  )
  const count = Number(r.rows[0]?.c ?? 0)
  return { count: Number.isFinite(count) ? count : 0 }
}

/**
 * @param {string} baseClause
 * @param {unknown[]} baseParams
 * @param {Record<string, unknown>} filterQuery
 * @param {string} userId
 */
function buildCustomerCountQuery(baseClause, baseParams, filterQuery, userId) {
  const needsAppLinkedUser =
    filterQuery.appLinked === '1' ||
    filterQuery.appLinked === 1 ||
    filterQuery.appLinked === true
  const userPlaceholder = `$${baseParams.length + 1}::text`
  const gaPlaceholder = `$${baseParams.length + (needsAppLinkedUser ? 2 : 1)}::int`
  const paramStart = baseParams.length + (needsAppLinkedUser ? 2 : 1)
  const filterBuilt = buildCustomerListWhereExtras(filterQuery, {
    userPlaceholder,
    gaPlaceholder,
    paramStart,
  })
  const filterClause =
    filterBuilt.whereFragments.length > 0 ? ` AND ${filterBuilt.whereFragments.join(' AND ')}` : ''
  const params = needsAppLinkedUser
    ? [...baseParams, userId, ...filterBuilt.params]
    : [...baseParams, ...filterBuilt.params]
  const sql = `
      SELECT COUNT(*)::int AS c
      FROM customers c
      WHERE (${baseClause}) AND c.deleted_at IS NULL${filterClause}
      `
  return { sql, params }
}

async function loadCustomerStats(pool, req, scope) {
  const userId = scope.userId
  const gaId = scope.gaId
  const vis = resolveCustomerVisibilitySqlForSelect(req, userId, gaId)
  if (vis.blocked) {
    return { total: 0, contracted: 0, uncontracted: 0, appLinked: 0 }
  }

  async function countForContractStatus(contractStatus) {
    const built = buildCustomerCountQuery(vis.clause, vis.params, { contractStatus }, userId)
    const r = await safeQuery(pool, built.sql, built.params)
    return Number(r.rows[0]?.c ?? 0)
  }

  const appLinkedBuilt = buildCustomerCountQuery(
    vis.clause,
    vis.params,
    { contractStatus: 'ALL', appLinked: '1' },
    userId,
  )
  const [contracted, uncontracted, appLinked] = await Promise.all([
    countForContractStatus('CONTRACTED'),
    countForContractStatus('UNCONTRACTED'),
    safeQuery(pool, appLinkedBuilt.sql, appLinkedBuilt.params).then((r) => Number(r.rows[0]?.c ?? 0)),
  ])

  return { total: contracted + uncontracted, contracted, uncontracted, appLinked }
}

/**
 * `ClaimRequestHistoryPage` draft tab(?status=draft) 행 수와 동일:
 * draft 상태 insurance_claim_requests + status=draft 미할당 case draft.
 *
 * @param {import('pg').Pool} pool
 * @param {import('express').Request} req
 * @param {number} gaId
 */
export async function countInsuranceClaimDraftHistoryRows(pool, req, gaId) {
  const requestScope = buildClaimRequestScopeWhere(req)
  const caseScope = buildClaimCaseScopeWhere(req)
  if (requestScope.params.length === 0 || caseScope.params.length === 0) {
    return 0
  }
  const [draftRequests, unassignedCaseDrafts] = await Promise.all([
    countClaimRequests(pool, gaId, requestScope, { status: 'draft' }),
    countUnassignedCompanyClaimDrafts(pool, gaId, caseScope, { caseStatus: 'draft' }),
  ])
  return draftRequests + unassignedCaseDrafts
}

async function loadInsuranceClaimBuckets(pool, req, scope) {
  const agentId = String(scope.userId ?? '').trim()
  const gaId = scope.gaId
  if (!agentId || gaId == null) {
    return { newIntake: 0, processing: 0, drafts: 0 }
  }

  const processingSql = `
    SELECT COUNT(*)::int AS c FROM customer_claim_requests r
    WHERE r.agent_id = $1::text AND r.status = 'processing'
  `
  const newSql = `
    SELECT COUNT(*)::int AS c FROM customer_claim_requests r
    WHERE r.agent_id = $1::text AND r.status = 'requested'
  `
  const [drafts, processing, fresh] = await Promise.all([
    countInsuranceClaimDraftHistoryRows(pool, req, gaId),
    pool.query(processingSql, [agentId]),
    pool.query(newSql, [agentId]),
  ])
  return {
    newIntake: Number(fresh.rows[0]?.c ?? 0),
    processing: Number(processing.rows[0]?.c ?? 0),
    drafts,
  }
}

async function loadCustomerAlerts(pool, req, scope, today) {
  const userId = scope.userId
  const gaId = scope.gaId
  const vis = resolveCustomerVisibilitySqlForSelect(req, userId, gaId)
  if (vis.blocked) {
    return { birthdayToday: 0, ageWithin30: 0, expiryWithin30: 0 }
  }
  const to30 = addDaysYmd(today, 30)
  const rows = await loadReminderSourceRows(pool, { userId, gaId, fromYmd: today, toYmd: to30 })
  const events = assembleReminderEvents({ ...rows, fromYmd: today, toYmd: to30 })

  const ageWithin30 = events.filter((e) => e.type === 'insurance_age_date').length
  const expiryWithin30 = events.filter((e) => e.type === 'car_expiry').length

  const todayPh = `$${vis.params.length + 1}`
  const birthdayTodaySql = `
    SELECT COUNT(*)::int AS c
    FROM customers c
    WHERE (${vis.clause}) AND c.deleted_at IS NULL
      AND c.birth_date IS NOT NULL
      AND EXTRACT(MONTH FROM c.birth_date)::int = EXTRACT(MONTH FROM ${todayPh}::date)::int
      AND EXTRACT(DAY FROM c.birth_date)::int = EXTRACT(DAY FROM ${todayPh}::date)::int
  `
  const birthdayRes = await safeQuery(pool, birthdayTodaySql, [...vis.params, today])

  return {
    birthdayToday: Number(birthdayRes.rows[0]?.c ?? 0),
    ageWithin30,
    expiryWithin30,
  }
}

async function loadLatestInsurerNews(pool, scope, limit) {
  const gaParam = '$1'
  const where = readableNewsletterWhere(gaParam)
  const r = await safeQuery(
    pool,
    `
    SELECT n.id, n.title, n.body_text, n.updated_at, n.created_at,
           ${NEWSLETTER_PUBLISHED_AT_SQL} AS published_at,
           COALESCE(NULLIF(TRIM(n.payload->>'insurerName'), ''), NULLIF(TRIM(n.payload->>'companyName'), ''), '원수사') AS company_label
    FROM insurance_company_newsletters n
    ${READABLE_NEWSLETTER_BOARD_JOIN}
    WHERE ${where}
    ORDER BY COALESCE(${NEWSLETTER_PUBLISHED_AT_SQL}, n.updated_at, n.created_at) DESC, n.id DESC
    LIMIT $2::int
    `,
    [scope.gaId, limit],
  )
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
  return {
    items: r.rows.map((row) => {
      const published = row.published_at ?? row.updated_at ?? row.created_at
      const ts = published ? new Date(published).getTime() : 0
      return {
        id: String(row.id),
        title: insurerNewsDashboardTitleFromRow(row),
        companyLabel: String(row.company_label ?? ''),
        dateLabel: published ? getKstDateString(new Date(published)) : '',
        isNew: ts >= weekAgo,
      }
    }),
  }
}

async function loadGaNotices(pool, scope, limit, today) {
  const r = await systemQuery(
    pool,
    `
    SELECT n.id, n.title, n.updated_at, n.created_at
    FROM admin_notices n
    INNER JOIN users u ON u.id = $1::text
    WHERE n.status = 'published'
      AND (n.starts_at IS NULL OR n.starts_at <= NOW())
      AND (n.ends_at IS NULL OR n.ends_at >= NOW())
      AND (
        n.audience_scope = $2::text
        OR (n.audience_scope = $3::text AND n.ga_id = u.ga_id)
      )
    ORDER BY n.updated_at DESC, n.id DESC
    LIMIT $4::int
    `,
    [scope.userId, ADMIN_NOTICE_AUDIENCE_GLOBAL, ADMIN_NOTICE_AUDIENCE_GA, limit],
  )
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
  return {
    items: r.rows.map((row) => {
      const published = row.updated_at ?? row.created_at
      const ts = published ? new Date(published).getTime() : 0
      return {
        id: Number(row.id),
        title: String(row.title ?? ''),
        dateLabel: published ? getKstDateString(new Date(published)) : '',
        isNew: ts >= weekAgo,
      }
    }),
  }
}

async function loadCustomerAppSms(pool, scope, req) {
  const smsScope = await resolveSmsAuthContext(pool, req)
  const unreadMessages = await pool.query(
    `
    SELECT COUNT(DISTINCT c.newsletter_id)::int AS c
    FROM customer_news_comments c
    INNER JOIN insurance_company_newsletters n ON n.id = c.newsletter_id
    WHERE n.deleted_at IS NULL
      AND COALESCE(NULLIF(TRIM(n.payload->>'publisherId'), ''), '') = $1::text
      AND c.author_type = 'customer'
      AND NOT EXISTS (
        SELECT 1 FROM customer_news_comments a
        WHERE a.newsletter_id = c.newsletter_id
          AND a.author_type = 'agent'
          AND a.created_at > c.created_at
      )
    `,
    [scope.userId],
  )
  const scheduledSms = await countScheduledMessages(pool, smsScope)
  return {
    unreadCustomerMessages: Number(unreadMessages.rows[0]?.c ?? 0),
    scheduledSms,
  }
}

export { buildCustomerCountQuery, resolveNextScheduleLabel }

async function loadRecentConsultations(pool, scope, limit) {
  const r = await safeQuery(
    pool,
    `
    SELECT cc.id, cc.customer_id, cc.body, cc.consultation_date, c.name AS customer_name
    FROM customer_consultations cc
    INNER JOIN customers c ON c.id = cc.customer_id AND c.deleted_at IS NULL
    WHERE cc.user_id = $1 AND cc.ga_id = $2
      AND COALESCE(c.owner_user_id, c.user_id) = $1
    ORDER BY cc.consultation_date DESC NULLS LAST, cc.created_at DESC, cc.id DESC
    LIMIT $3
    `,
    [scope.userId, scope.gaId, limit],
  )
  return {
    items: r.rows.map((row) => ({
      id: Number(row.id),
      customerId: Number(row.customer_id),
      customerName: String(row.customer_name ?? ''),
      summary: String(row.body ?? '').trim().slice(0, 80),
      consultationDate: row.consultation_date ? String(row.consultation_date).slice(0, 10) : null,
    })),
  }
}