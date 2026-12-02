import { parseGaId } from '../lib/parseGaId.js'
import { normalizeRbacRole } from '../lib/rbacScope.js'
import {
  GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST,
  USERS_SELF_REF_BLOCK_COLUMNS,
} from '../lib/gaStaffHardDeleteAllowlist.js'
import { revokeUserAuthSessionsOnClient } from './accountDeletionService.js'
import { writeSecurityAudit } from '../lib/securityAudit.js'

const SAFE_IDENT = /^[a-z_][a-z0-9_]*$/

export class StaffDeleteBlockedError extends Error {
  /**
   * @param {{ table: string, column: string, count: number, classification: string }[]} blockers
   */
  constructor(blockers) {
    super('STAFF_DELETE_BLOCKED_DEPENDENCIES')
    this.name = 'StaffDeleteBlockedError'
    this.code = 'STAFF_DELETE_BLOCKED_DEPENDENCIES'
    this.blockers = blockers
  }
}

function assertSafeIdent(name) {
  const s = String(name ?? '')
  if (!SAFE_IDENT.test(s)) {
    throw new Error(`unsafe_sql_ident:${s}`)
  }
  return s
}

/**
 * @param {string} ident
 * @returns {string}
 */
export function quotePgIdent(ident) {
  const safe = assertSafeIdent(ident)
  return `"${safe.replace(/"/g, '""')}"`
}

/**
 * @param {import('pg').PoolClient} client
 * @returns {Promise<{ tableName: string, columnName: string, onDelete: string }[]>}
 */
export async function listPublicUsersIdForeignKeys(client) {
  const { rows } = await client.query(
    `
    SELECT
      child.relname AS table_name,
      att.attname AS column_name,
      c.confdeltype AS on_delete_code
    FROM pg_constraint c
    JOIN pg_class child ON child.oid = c.conrelid
    JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
    JOIN pg_class parent ON parent.oid = c.confrelid
    JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
    JOIN LATERAL unnest(c.conkey) AS colnum(attnum) ON true
    JOIN pg_attribute att ON att.attrelid = child.oid AND att.attnum = colnum.attnum
    WHERE c.contype = 'f'
      AND child_ns.nspname = 'public'
      AND parent_ns.nspname = 'public'
      AND parent.relname = 'users'
      AND att.attname IS NOT NULL
    ORDER BY child.relname, att.attname
    `,
  )
  const onDeleteLabel = { a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT' }
  return rows.map((row) => ({
    tableName: String(row.table_name),
    columnName: String(row.column_name),
    onDelete: onDeleteLabel[String(row.on_delete_code)] ?? String(row.on_delete_code ?? ''),
  }))
}

/**
 * @param {string} tableName
 * @param {string} columnName
 * @param {number} count
 */
function classifyBlocker(tableName, columnName, count) {
  if (tableName === 'users' && USERS_SELF_REF_BLOCK_COLUMNS.has(columnName)) {
    return { table: tableName, column: columnName, count, classification: '초대한 계정 참조' }
  }
  return { table: tableName, column: columnName, count, classification: '업무·연관 데이터' }
}

/**
 * @param {{ table: string, column: string, count: number, classification: string }[]} blockers
 */
export function formatStaffDeleteBlockedMessage(blockers) {
  const parts = blockers.map((b) => `${b.classification}(${b.table}: ${b.count}건)`)
  return `이 스태프 계정에 연결된 데이터가 있어 영구 삭제할 수 없습니다. ${parts.join(', ')}`
}

/**
 * 카탈로그 FK 목록 + 참조 건수로 삭제 가능 여부 판정 (테스트·런타임 공용).
 *
 * @param {{ tableName: string, columnName: string }[]} fkRows
 * @param {Map<string, number>} countByKey key = `${table}:${column}`
 */
export function evaluateStaffDeleteDependencyBlockers(fkRows, countByKey) {
  /** @type {{ table: string, column: string, count: number, classification: string }[]} */
  const blockers = []
  for (const fk of fkRows) {
    const { tableName, columnName } = fk
    const key = `${tableName}:${columnName}`
    const count = countByKey.get(key) ?? 0
    if (count <= 0) {
      continue
    }
    if (GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST.has(tableName)) {
      continue
    }
    if (tableName === 'users' && !USERS_SELF_REF_BLOCK_COLUMNS.has(columnName)) {
      continue
    }
    blockers.push(classifyBlocker(tableName, columnName, count))
  }
  return blockers
}

/**
 * @param {import('pg').PoolClient} client
 * @param {string} userId
 * @param {{ tableName: string, columnName: string }[]} fkRows
 */
export async function purgeAllowlistedUserReferences(client, userId, fkRows) {
  const uid = String(userId ?? '').trim()
  const seenTables = new Set()
  for (const fk of fkRows) {
    const { tableName, columnName } = fk
    if (!GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST.has(tableName)) {
      continue
    }
    const dedupe = `${tableName}:${columnName}`
    if (seenTables.has(dedupe)) {
      continue
    }
    seenTables.add(dedupe)
    const tableQ = quotePgIdent(tableName)
    const colQ = quotePgIdent(columnName)
    await client.query(`DELETE FROM ${tableQ} WHERE ${colQ} = $1`, [uid])
  }
}

/**
 * @param {import('pg').PoolClient} client
 * @param {string} userId
 */
export async function assertNoBlockingUserReferences(client, userId) {
  const fkRows = await listPublicUsersIdForeignKeys(client)
  const countByKey = new Map()
  const uid = String(userId ?? '').trim()
  for (const fk of fkRows) {
    const { tableName, columnName } = fk
    const key = `${tableName}:${columnName}`
    if (countByKey.has(key)) {
      continue
    }
    const tableQ = quotePgIdent(tableName)
    const colQ = quotePgIdent(columnName)
    const r = await client.query(`SELECT count(*)::int AS c FROM ${tableQ} WHERE ${colQ} = $1`, [uid])
    countByKey.set(key, Number(r.rows[0]?.c ?? 0))
  }
  const blockers = evaluateStaffDeleteDependencyBlockers(fkRows, countByKey)
  if (blockers.length > 0) {
    throw new StaffDeleteBlockedError(blockers)
  }
  return fkRows
}

/**
 * @param {import('pg').PoolClient} client
 * @param {string} actorUserId
 * @param {string} actorRole
 * @param {number} actorGaId
 * @param {string} targetUserId
 */
export async function runGaStaffHardDeleteOnClient(client, { actorUserId, actorRole, actorGaId, targetUserId }) {
  const targetId = String(targetUserId ?? '').trim()
  const actorId = String(actorUserId ?? '').trim()
  if (!targetId) {
    throw new Error('targetUserId required')
  }
  if (actorId && actorId === targetId) {
    const err = new Error('SELF_DELETE_FORBIDDEN')
    err.code = 'SELF_DELETE_FORBIDDEN'
    throw err
  }

  const lock = await client.query(
    `
    SELECT id, username, role, ga_id, display_name
    FROM users
    WHERE id = $1
    FOR UPDATE
    `,
    [targetId],
  )
  if (lock.rowCount === 0) {
    const err = new Error('NOT_FOUND')
    err.code = 'NOT_FOUND'
    throw err
  }
  const row = lock.rows[0]
  const targetGaId = parseGaId(row.ga_id)
  const actorGa = parseGaId(actorGaId)
  if (targetGaId == null || actorGa == null || targetGaId !== actorGa) {
    const err = new Error('GA_SCOPE_FORBIDDEN')
    err.code = 'GA_SCOPE_FORBIDDEN'
    throw err
  }
  if (normalizeRbacRole(row.role) !== 'GA_STAFF') {
    const err = new Error('ROLE_FORBIDDEN')
    err.code = 'ROLE_FORBIDDEN'
    throw err
  }

  const deletedUsername = String(row.username ?? '').trim()
  const deletedDisplayName = String(row.display_name ?? '').trim()

  const fkRows = await assertNoBlockingUserReferences(client, targetId)
  await revokeUserAuthSessionsOnClient(client, targetId)
  await purgeAllowlistedUserReferences(client, targetId, fkRows)

  const del = await client.query(`DELETE FROM users WHERE id = $1`, [targetId])
  if (del.rowCount === 0) {
    const err = new Error('NOT_FOUND')
    err.code = 'NOT_FOUND'
    throw err
  }

  await writeSecurityAudit(client, {
    actorUserId: actorId,
    actorRole: String(actorRole ?? 'GA_ADMIN'),
    action: 'ga_staff_hard_delete',
    targetType: 'user',
    targetId: deletedUsername || targetId,
    gaId: actorGa,
    meta: {
      deletedUserId: targetId,
      deletedUsername,
      deletedDisplayName,
    },
  })

  return { deletedUserId: targetId, deletedUsername }
}

/**
 * @param {import('pg').Pool} pool
 * @param {object} params
 */
export async function executeGaStaffHardDeleteTransaction(pool, params) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await runGaStaffHardDeleteOnClient(client, params)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    throw error
  } finally {
    client.release()
  }
}