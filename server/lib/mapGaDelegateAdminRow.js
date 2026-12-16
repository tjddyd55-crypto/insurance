import { toIsoString } from './customerRowMap.js'
import { normalizeRbacRole } from './rbacScope.js'

/** @param {Record<string, unknown>} row */
export function mapGaDelegateAdminRow(row) {
  const st = String(row.status ?? 'active').toLowerCase()
  let statusLabel = 'ACTIVE'
  if (st === 'blocked') {
    statusLabel = 'BLOCKED'
  } else if (st === 'inactive') {
    statusLabel = 'INACTIVE'
  }
  const code = row.ga_code ?? ''
  return {
    id: String(row.id),
    ga_id: row.ga_id,
    gaCode: typeof code === 'string' ? code.trim().toUpperCase() : '',
    gaName: String(row.ga_name ?? '').trim(),
    username: String(row.username ?? '').trim(),
    role: normalizeRbacRole(row.role),
    status: st,
    statusLabel,
    created_at: toIsoString(row.created_at),
  }
}