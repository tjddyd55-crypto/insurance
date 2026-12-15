import {
  formatGenderLabel,
  formatLocalYmd,
  getSangnyeongDday,
  kstTodayCalendarDate,
  normalizeCustomerGender,
  resolveCustomerInsuranceMetrics,
} from '../../shared/customerInsuranceMetrics.js'
import {
  matchesCustomerTargetFilters,
  matchesTargetGender,
  parseOptionalFilterInt,
} from '../../shared/customerTargetFilters.js'
import { dedupeCustomersById, dedupeCustomersForSearch } from '../lib/customerSearchDedupe.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { isValidKoreanMobilePhone, normalizeSmsPhone } from './smsPhone.js'
import { evaluateMarketingSmsRecipientSkip } from './smsMarketingSendability.js'
import { loadOptOutPhoneSet } from './smsScope.js'

const MAX_SEARCH_RESULTS = 5000

export async function listSmsDeviceContactLabels(executor, { userId, tenantId }) {
  const result = await systemQuery(executor, `
    SELECT DISTINCT cf.label
    FROM customer_custom_fields cf
    JOIN customers c ON c.id = cf.customer_id AND c.user_id = cf.user_id
    JOIN users u ON u.id = c.user_id AND u.ga_id = cf.ga_id
    JOIN tenants t ON t.legacy_ga_id = u.ga_id AND t.id = $2
    WHERE c.user_id = $1 AND c.deleted_at IS NULL AND cf.deleted_at IS NULL
      AND cf.value = '휴대폰 연락처'
    ORDER BY cf.label
  `, [userId, tenantId])
  return result.rows.map(row => row.label)
}

function parseOptionalInt(value) {
  return parseOptionalFilterInt(value)
}

function normalizeBirthYmd(row) {
  const metrics = resolveCustomerInsuranceMetrics(row)
  if (metrics.birthDateYmd) {
    return metrics.birthDateYmd
  }
  if (row?.birth_date) {
    const d = row.birth_date instanceof Date ? row.birth_date : new Date(row.birth_date)
    if (!Number.isNaN(d.getTime())) {
      return formatLocalYmd(d)
    }
  }
  return null
}

export function matchesSearch(row, search) {
  const q = String(search ?? '').trim()
  if (!q) {
    return true
  }
  const lower = q.toLowerCase()
  const name = String(row.name ?? '').toLowerCase()
  const phone = String(row.phone ?? '').replace(/\D/g, '')
  const birthYmd = normalizeBirthYmd(row) ?? ''
  const phoneQuery = q.replace(/\D/g, '')
  const phoneMatch = phoneQuery.length > 0 && phone.includes(phoneQuery)
  const birthMatch = birthYmd.includes(q)
  return name.includes(lower) || phoneMatch || birthMatch
}

function parseIncludeBlocked(value) {
  if (value === true || value === 'true' || value === '1') {
    return true
  }
  return false
}

function matchesGender(row, genderFilter) {
  return matchesTargetGender(row, genderFilter)
}

function matchesSangnyeong(row, sangnyeongDays, today = new Date()) {
  return matchesCustomerTargetFilters(
    row,
    { gender: 'all', sangnyeongDays, insuranceAgeFrom: null, insuranceAgeTo: null },
    today,
  )
}

function matchesInsuranceAge(row, from, to, today = new Date()) {
  return matchesCustomerTargetFilters(
    row,
    { gender: 'all', sangnyeongDays: null, insuranceAgeFrom: from, insuranceAgeTo: to },
    today,
  )
}

function readCustomerSmsOptOut(row) {
  return row?.sms_opt_out === true
}

function buildEligibility(row, optOutSet) {
  const evaluated = evaluateMarketingSmsRecipientSkip({
    phone: row.phone,
    customer: row,
    optOutPhoneSet: optOutSet,
  })
  return {
    canSend: evaluated.sendable,
    blockedReason: evaluated.skipReason,
  }
}

function mapCustomerRow(row, optOutSet, today = new Date()) {
  const metrics = resolveCustomerInsuranceMetrics(row, today)
  const gender = normalizeCustomerGender(row.gender)
  const birthDate = normalizeBirthYmd(row)
  const sangnyeongDday = metrics.maturityYmd ? getSangnyeongDday(metrics.maturityYmd, today) : null
  const eligibility = buildEligibility(row, optOutSet)
  const phone = normalizeSmsPhone(row.phone)

  return {
    customerId: Number(row.id),
    name: String(row.name ?? '').trim(),
    gender,
    genderLabel: formatGenderLabel(gender),
    birthDate,
    phone: phone || null,
    phoneDisplay: phone || '-',
    insuranceAge: metrics.insuranceAge,
    sangnyeongDday,
    sangnyeongLabel:
      sangnyeongDday == null
        ? '-'
        : sangnyeongDday === 0
          ? '상령일 D-0'
          : `상령일 D-${sangnyeongDday}`,
    canSend: eligibility.canSend,
    blockedReason: eligibility.blockedReason,
    smsOptOut: readCustomerSmsOptOut(row),
    contractStatus: row.contract_status ?? 'CONTRACTED',
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {{
 *   search?: string;
 *   gender?: string;
 *   sangnyeongDays?: string | number;
 *   insuranceAgeFrom?: string | number;
 *   insuranceAgeTo?: string | number;
 *   includeBlocked?: boolean | string;
 *   contractStatus?: string;
 * }} query
 */
export async function searchSmsRecipientCustomers(executor, scope, query = {}) {
  const genderFilter =
    query.gender === 'male' || query.gender === 'female' ? query.gender : 'all'
  const contractStatus = query.contractStatus ?? 'CONTRACTED'
  if (!['CONTRACTED', 'UNCONTRACTED', 'ALL'].includes(contractStatus)) {
    const err = new Error('sms_customer_contract_status_invalid')
    err.status = 400
    err.publicMessage = '고객 계약 구분이 올바르지 않습니다.'
    throw err
  }
  const rawLabels = query.deviceContactLabel
  const inputLabels = Array.isArray(rawLabels) ? rawLabels : rawLabels == null ? [] : [rawLabels]
  if (inputLabels.some(label => typeof label !== 'string' || !label.trim() || label.trim().length > 100)) {
    const err = new Error('sms_customer_contact_label_invalid')
    err.status = 400
    err.publicMessage = '연락처 그룹이 올바르지 않습니다.'
    throw err
  }
  const labels = [...new Set(inputLabels.map(label => label.trim()))]
  const labelWhere = labels.length ? `
    AND EXISTS (
      SELECT 1 FROM customer_custom_fields cf
      WHERE cf.customer_id = c.id AND cf.user_id = c.user_id AND cf.ga_id = u.ga_id
        AND cf.deleted_at IS NULL AND cf.value = '휴대폰 연락처' AND cf.label = ANY($5::text[])
    )` : ''
  const includeBlocked = parseIncludeBlocked(query.includeBlocked)
  const today = kstTodayCalendarDate()

  const r = await systemQuery(
    executor,
    `
    SELECT DISTINCT ON (c.id)
      c.id,
      c.name,
      c.phone,
      c.gender,
      c.ssn,
      c.insurance_age,
      c.next_age_date,
      c.birth_date,
      c.created_at,
      c.sms_opt_out, c.contract_status
    FROM customers c
    INNER JOIN users u ON u.id = c.user_id
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id
    WHERE c.user_id = $1
      AND t.id = $2
      AND c.deleted_at IS NULL
      AND ($4 = 'ALL' OR c.contract_status = $4)
      ${labelWhere}
    ORDER BY c.id ASC, c.created_at DESC
    LIMIT $3
    `,
    [scope.userId, scope.tenantId, MAX_SEARCH_RESULTS, contractStatus, ...(labels.length ? [labels] : [])],
  )

  const phones = r.rows.map((row) => normalizeSmsPhone(row.phone)).filter(Boolean)
  const optOutSet = await loadOptOutPhoneSet(executor, { tenantId: scope.tenantId, phones })

  const filteredRows = []
  for (const row of r.rows) {
    if (!matchesSearch(row, query.search)) {
      continue
    }
    if (!matchesGender(row, genderFilter)) {
      continue
    }
    if (!matchesSangnyeong(row, query.sangnyeongDays, today)) {
      continue
    }
    if (!matchesInsuranceAge(row, query.insuranceAgeFrom, query.insuranceAgeTo, today)) {
      continue
    }
    filteredRows.push(row)
  }

  const { customers: dedupedRows } = dedupeCustomersForSearch(filteredRows)

  const filtered = []
  for (const row of dedupedRows) {
    const mapped = mapCustomerRow(row, optOutSet, today)
    if (!includeBlocked && !mapped.canSend) {
      continue
    }
    filtered.push(mapped)
  }

  return {
    customers: filtered,
    totalCount: filtered.length,
    filteredCount: filtered.length,
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {{ tenantId: number; userId: string }} scope
 * @param {number[]} customerIds
 */
export async function loadSmsRecipientCustomersByIds(executor, scope, customerIds) {
  const ids = [...new Set(customerIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
  if (ids.length === 0) {
    return []
  }

  const r = await systemQuery(
    executor,
    `
    SELECT DISTINCT ON (c.id)
      c.id,
      c.name,
      c.phone,
      c.gender,
      c.ssn,
      c.insurance_age,
      c.next_age_date,
      c.birth_date,
      c.created_at,
      c.sms_opt_out, c.contract_status
    FROM customers c
    INNER JOIN users u ON u.id = c.user_id
    INNER JOIN tenants t ON t.legacy_ga_id = u.ga_id
    WHERE c.user_id = $1
      AND t.id = $2
      AND c.id = ANY($3::int[])
      AND c.deleted_at IS NULL
    ORDER BY c.id ASC, c.created_at DESC
    `,
    [scope.userId, scope.tenantId, ids],
  )

  const phones = r.rows.map((row) => normalizeSmsPhone(row.phone)).filter(Boolean)
  const optOutSet = await loadOptOutPhoneSet(executor, { tenantId: scope.tenantId, phones })
  const today = kstTodayCalendarDate()
  const { customers: dedupedRows } = dedupeCustomersForSearch(r.rows)
  return dedupedRows.map((row) => mapCustomerRow(row, optOutSet, today))
}

export function mergeRecipientSelections(existing, incoming, options = {}) {
  const seenCustomerIds = new Set(existing.map((item) => item.customerId))
  const seenPhones = new Set(
    existing
      .map((item) => normalizeSmsPhone(item.phone))
      .filter(Boolean),
  )

  const added = []
  const skipped = {
    already_added: 0,
    duplicate_phone: 0,
    no_phone: 0,
    invalid_phone: 0,
    opt_out: 0,
  }

  for (const item of incoming) {
    if (seenCustomerIds.has(item.customerId)) {
      skipped.already_added += 1
      continue
    }

    const phone = normalizeSmsPhone(item.phone)
    if (phone && seenPhones.has(phone)) {
      skipped.duplicate_phone += 1
      continue
    }

    let blockedReason = item.blockedReason
    let canSend = item.canSend
    if (!phone) {
      blockedReason = 'no_phone'
      canSend = false
      skipped.no_phone += 1
    } else if (!isValidKoreanMobilePhone(phone)) {
      blockedReason = 'invalid_phone'
      canSend = false
      skipped.invalid_phone += 1
    } else if (blockedReason === 'opt_out') {
      canSend = false
      skipped.opt_out += 1
    } else if (blockedReason === 'customer_sms_opt_out') {
      canSend = false
      skipped.customer_sms_opt_out = (skipped.customer_sms_opt_out ?? 0) + 1
    }

    seenCustomerIds.add(item.customerId)
    if (phone) {
      seenPhones.add(phone)
    }

    added.push({
      ...item,
      phone: phone || null,
      canSend: Boolean(canSend && !blockedReason),
      blockedReason: canSend ? null : blockedReason,
    })
  }

  return {
    recipients: [...existing, ...added],
    addedCount: added.length,
    skipped,
  }
}

export { MAX_SEARCH_RESULTS, dedupeCustomersById }
