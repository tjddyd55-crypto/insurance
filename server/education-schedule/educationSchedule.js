import { KOREAN_HOLIDAYS } from '../../shared/schedule/koreanHolidays.js'
import { isGeneralGaCompanyCode } from '../lib/generalGa.js'
import { parseGaId } from '../lib/parseGaId.js'
import { isGaOpsRole, isNewsManagerRole, isSuperAdminRole, normalizeRbacRole } from '../lib/rbacScope.js'

const scopeColumns = {
  GROUP_COMMON: 'ga_group_id',
  GA_COMMON: 'ga_id',
  BRANCH: 'branch_ga_id',
}

const scheduleFields = `
  id, to_char(edu_date, 'YYYY-MM-DD') AS date, title, instructor, emphasis,
  public_scope AS "publicScope", coalesce(ga_group_id, ga_id, branch_ga_id) AS "scopeId"
`

export const MAX_SCHEDULE_ROWS = 500
const invalidText = /[\0\p{Surrogate}]/u

export function educationError(status, code, message) {
  return Object.assign(new Error(message), { status, code, educationScheduleError: true })
}

export function isEducationMonth(value) {
  return typeof value === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function isEducationDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function normalizeEducationText(value) {
  return value.replace(/\s+/gu, ' ').trim()
}

export function validateScheduleInput(input, { partial = false } = {}) {
  const { date, title, instructor, emphasis } = input ?? {}
  const result = {}
  if (!partial || date !== undefined) {
    if (!isEducationDate(date)) {
      throw educationError(400, 'INVALID_DATE', '올바른 교육일자를 입력해 주세요.')
    }
    result.date = date
  }
  if (!partial || title !== undefined) {
    const normalized = typeof title === 'string' ? normalizeEducationText(title) : ''
    if (!normalized || [...normalized].length > 160 || invalidText.test(normalized)) {
      throw educationError(400, 'INVALID_TITLE', '교육기관/제목을 1~160자로 입력해 주세요.')
    }
    result.title = normalized
  }
  if (!partial || instructor !== undefined) {
    const normalized = typeof instructor === 'string' ? normalizeEducationText(instructor) : ''
    if ((instructor != null && typeof instructor !== 'string') || [...normalized].length > 100 || invalidText.test(normalized)) {
      throw educationError(400, 'INVALID_INSTRUCTOR', '강사를 100자 이내로 입력해 주세요.')
    }
    result.instructor = normalized
  }
  if (emphasis !== undefined) {
    if (!['normal', 'highlight', 'important'].includes(emphasis)) {
      throw educationError(400, 'INVALID_EMPHASIS', '교육일정 강조 유형을 확인해 주세요.')
    }
    result.emphasis = emphasis
  }
  if (Object.keys(result).length === 0) {
    throw educationError(400, 'NO_CHANGES', '수정할 항목을 입력해 주세요.')
  }
  return result
}

function scope(type, id, label) {
  return { key: `${type}:${id}`, type, id, label }
}

function gaScope(ga) {
  if (ga.group_id == null) return scope('GA_COMMON', ga.id, `${ga.name} (GA 공통)`)
  return scope('BRANCH', ga.id, `${ga.group_name} · ${ga.name}`)
}

function groupScope(groupId, name) {
  return scope('GROUP_COMMON', groupId, `${name} (그룹 공통)`)
}

const activeGas = `
  SELECT g.id, g.name, g.code, m.group_id, gg.name AS group_name, gg.is_active AS group_active
  FROM ga_companies g
  LEFT JOIN ga_group_members m ON m.ga_id = g.id
  LEFT JOIN ga_groups gg ON gg.id = m.group_id
  WHERE g.is_deleted = false AND g.status = 'active'
`

export async function loadEducationAccess(db, user) {
  // Resolve the current DB role and organization independently of JWT claims.
  if (isNewsManagerRole(user.role)) {
    throw educationError(403, 'FORBIDDEN', '교육일정에 접근할 수 없습니다.')
  }
  const { rows: [actor] } = await db.query(
    `SELECT id, role, ga_id FROM users WHERE id = $1 AND is_deleted = false AND status = 'active'`,
    [user.id],
  )
  if (!actor) throw educationError(403, 'FORBIDDEN', '교육일정에 접근할 수 없습니다.')
  const role = normalizeRbacRole(actor.role)
  if (isNewsManagerRole(role)) {
    throw educationError(403, 'FORBIDDEN', '교육일정에 접근할 수 없습니다.')
  }

  if (isSuperAdminRole(role)) {
    const { rows: gas } = await db.query(`${activeGas} ORDER BY g.name, g.id`)
    const { rows: groups } = await db.query('SELECT id, name FROM ga_groups WHERE is_active = true ORDER BY name, id')
    const scopes = [
      ...groups.map((g) => groupScope(g.id, g.name)),
      ...gas.filter((ga) => !isGeneralGaCompanyCode(ga.code)).map(gaScope),
    ]
    return { role, canSelectScope: true, read: scopes, write: scopes }
  }

  const { rows: [ga] } = await db.query(`${activeGas} AND g.id = $1`, [parseGaId(actor.ga_id)])
  if (!ga || isGeneralGaCompanyCode(ga.code)) {
    throw educationError(403, 'FORBIDDEN', '교육일정을 조회할 수 있는 소속이 없습니다.')
  }
  const own = gaScope(ga)
  return {
    role,
    canSelectScope: false,
    read: ga.group_active ? [own, groupScope(ga.group_id, ga.group_name)] : [own],
    write: isGaOpsRole(role) ? [own] : [],
  }
}

export function selectEducationScopes(access, key, { write = false } = {}) {
  if (write && access.write.length === 0) {
    throw educationError(403, 'FORBIDDEN', '교육일정을 관리할 권한이 없습니다.')
  }
  if (!access.canSelectScope) {
    if (key !== undefined) throw educationError(403, 'INVALID_SCOPE', '소속 범위만 사용할 수 있습니다.')
    return write ? access.write[0] : access.read
  }
  if (key === undefined && !write) return []
  if (key === undefined) throw educationError(400, 'SCOPE_REQUIRED', '일정 범위를 선택해 주세요.')
  const selected = (write ? access.write : access.read).find((option) => option.key === key)
  if (!selected) throw educationError(404, 'INVALID_SCOPE', '일정 범위를 찾을 수 없습니다.')
  return write ? selected : [selected]
}

function scopedWhere(scopes, params) {
  const predicates = Object.entries(scopeColumns).flatMap(([type, column]) => {
    const ids = scopes.filter((item) => item.type === type).map((item) => item.id)
    if (!ids.length) return []
    params.push(ids)
    return [`(public_scope = '${type}' AND ${column} = ANY($${params.length}::int[]))`]
  })
  return predicates.length ? `(${predicates.join(' OR ')})` : 'FALSE'
}

function presentSchedule(row, access) {
  const canEdit = access.write.some((option) => option.type === row.publicScope && option.id === row.scopeId)
  return { ...row, canEdit, canDelete: canEdit }
}

export async function listEducationSchedules(db, access, month, key) {
  const selected = selectEducationScopes(access, key)
  const params = [`${month}-01`]
  const { rows } = selected.length ? await db.query(
    `SELECT ${scheduleFields} FROM education_schedules
     WHERE edu_date >= $1::date AND edu_date < $1::date + interval '1 month'
       AND ${scopedWhere(selected, params)}
     ORDER BY edu_date, created_at, id`,
    params,
  ) : { rows: [] }
  return {
    month,
    schedules: rows.map((row) => presentSchedule(row, access)),
    holidays: Object.entries(KOREAN_HOLIDAYS)
      .filter(([date]) => date.startsWith(month + '-'))
      .map(([date, name]) => ({ date, name })),
    canCreate: access.write.length > 0,
    canSelectScope: access.canSelectScope,
    readScopes: access.read,
    writeScopes: access.write,
    selectedScope: selected.length === 1 ? selected[0].key : null,
  }
}

function missingSchedule() {
  return educationError(404, 'NOT_FOUND', '교육일정을 찾을 수 없습니다.')
}

function rowId(id) {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) throw missingSchedule()
  return id
}

export async function getEducationSchedule(db, access, id) {
  const params = [rowId(id)]
  const { rows: [row] } = await db.query(
    `SELECT ${scheduleFields} FROM education_schedules WHERE id = $1 AND ${scopedWhere(access.read, params)}`,
    params,
  )
  if (!row) throw missingSchedule()
  return presentSchedule(row, access)
}

export async function insertEducationSchedule(db, target, userId, input) {
  const column = scopeColumns[target.type]
  const { rows: [row] } = await db.query(
    `INSERT INTO education_schedules (public_scope, ${column}, edu_date, title, instructor, created_by, updated_by, emphasis)
     VALUES ($1, $2, $3::date, $4, $5, $6, $6, $7)
     ON CONFLICT (${column}, edu_date, title, instructor) WHERE public_scope = '${target.type}'
     DO NOTHING RETURNING ${scheduleFields}`,
    [target.type, target.id, input.date, input.title, input.instructor, userId, input.emphasis ?? 'normal'],
  )
  return row ? { ...row, canEdit: true, canDelete: true } : null
}

export function duplicateEducationSchedule() {
  return educationError(409, 'DUPLICATE', '같은 날짜에 동일한 교육일정이 이미 있습니다.')
}

function assertCanWrite(access) {
  if (!isGaOpsRole(access.role)) {
    throw educationError(403, 'FORBIDDEN', '교육일정을 관리할 권한이 없습니다.')
  }
}

export async function updateEducationSchedule(db, access, id, userId, body) {
  assertCanWrite(access)
  const input = validateScheduleInput(body, { partial: true })
  const params = [rowId(id), input.date ?? null, input.title ?? null, input.instructor ?? null, userId, input.emphasis ?? null]
  try {
    const { rows: [row] } = await db.query(
      `UPDATE education_schedules
       SET edu_date = coalesce($2::date, edu_date), title = coalesce($3, title),
           instructor = coalesce($4, instructor), emphasis = coalesce($6, emphasis), updated_by = $5, updated_at = NOW()
       WHERE id = $1 AND ${scopedWhere(access.write, params)}
       RETURNING ${scheduleFields}`,
      params,
    )
    if (!row) throw missingSchedule()
    return presentSchedule(row, access)
  } catch (error) {
    if (error.code === '23505') throw duplicateEducationSchedule()
    throw error
  }
}

export async function deleteEducationSchedule(db, access, id) {
  assertCanWrite(access)
  const params = [rowId(id)]
  const { rowCount } = await db.query(
    `DELETE FROM education_schedules WHERE id = $1 AND ${scopedWhere(access.write, params)}`,
    params,
  )
  if (!rowCount) throw missingSchedule()
}

export function scheduleDuplicateKey({ date, title, instructor }) {
  return JSON.stringify([date, title, instructor])
}

export async function findScheduleDuplicateKeys(db, target, candidates) {
  const valid = candidates.filter((row) => row.date)
  if (!valid.length) return new Set()
  const params = [JSON.stringify(valid.map(({ date, title, instructor }) => ({ date, title, instructor })))]
  const { rows } = await db.query(
    `SELECT ${scheduleFields} FROM education_schedules
     WHERE ${scopedWhere([target], params)}
       AND (edu_date, title, instructor) IN (
         SELECT date, title, instructor FROM jsonb_to_recordset($1::jsonb)
         AS candidate(date date, title text, instructor text)
       )`,
    params,
  )
  return new Set(rows.map(scheduleDuplicateKey))
}
