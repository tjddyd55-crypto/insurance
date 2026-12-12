import { normalizePhoneForCustomerDedupe } from '../lib/customerSearchDedupe.js'
import { systemQuery } from '../utils/dbSafeQuery.js'
import { CUSTOMER_CUSTOM_FIELD_LABEL_MAX } from '../apis/customerCustomFieldsApi.js'

export function deviceContactPhone(value) {
  let digits = normalizePhoneForCustomerDedupe(value)
  if (digits.startsWith('82')) {
    const domestic = digits.slice(2).replace(/^0?/, '0')
    if (domestic.length >= 8 && domestic.length <= 11) digits = domestic
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

export async function importDeviceContacts(pool, scope, contacts) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const params = [scope.userId, scope.tenantId]
    // Serialize retries and simultaneous imports for the same owner.
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('device-contact:' || $1 || ':' || $2::text, 0))", params)
    const existing = await systemQuery(db, `
      SELECT phone FROM customers
      WHERE owner_user_id = $1 AND tenant_id = $2 AND deleted_at IS NULL
    `, params)
    const phones = new Set(existing.rows.flatMap((row) =>
      String(row.phone ?? '').split(/[/|;,]+/).map(deviceContactPhone).filter(Boolean),
    ))
    const results = []
    for (const [index, contact] of contacts.entries()) {
      const name = typeof contact?.name === 'string' ? contact.name.trim() : ''
      const phone = typeof contact?.phone === 'string' && contact.phone.length <= 64 ? deviceContactPhone(contact.phone) : null
      const labels = contact?.labels === undefined ? [] : contact.labels
      const validLabels = Array.isArray(labels) && labels.every((label) =>
        typeof label === 'string' && label.trim() && label.trim().length <= CUSTOMER_CUSTOM_FIELD_LABEL_MAX,
      )
      if (!name || name.length > 100 || !phone || !validLabels) {
        results.push({ index, status: 'invalid' })
      } else if (phones.has(phone)) {
        results.push({ index, status: 'duplicate' })
      } else {
        const inserted = await systemQuery(db, `
          INSERT INTO customers
            (user_id, ga_id, tenant_id, owner_user_id, created_by_user_id, visibility_scope, name, phone, contract_status, sms_opt_out)
          VALUES ($1, $2, $3, $1, $1, 'own', $4, $5, 'UNCONTRACTED', true)
          RETURNING id
        `, [scope.userId, scope.gaId, scope.tenantId, name, phone])
        if (labels.length) {
          await systemQuery(db, `
            INSERT INTO customer_custom_fields (customer_id, user_id, ga_id, label, value, sort_order)
            SELECT $1, $2, $3, label, '휴대폰 연락처', ordinal - 1
            FROM unnest($4::text[]) WITH ORDINALITY AS labels(label, ordinal)
          `, [inserted.rows[0].id, scope.userId, scope.gaId, [...new Set(labels.map((label) => label.trim()))]])
        }
        phones.add(phone)
        results.push({ index, status: 'created' })
      }
    }
    await db.query('COMMIT')
    return results
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}
