import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSmsRecipientGroupMembers, mapGroupRow } from './smsRecipientGroupService.js'
import { resolveAiSmsGroupMembers } from './resolveAiSmsGroupMembers.js'

test('mapGroupRow marks legacy AI group without saved query', () => {
  const row = mapGroupRow({
    id: 50,
    name: '30세 이상 남성',
    description: '',
    recipient_count: 3,
    group_type: 'AI',
    ai_query: null,
    ai_source_text: null,
    ai_applied_conditions: null,
    members_refreshed_at: null,
    last_sent_at: null,
    created_at: new Date('2026-12-01'),
    updated_at: new Date('2026-12-01'),
  })
  assert.equal(row.conditionsSaved, false)
  assert.equal(row.legacyStaticMembers, true)
})

test('loadSmsRecipientGroupMembers returns stored members for legacy AI group', async () => {
  const legacyRow = {
    id: 50,
    name: 'legacy',
    description: '',
    recipient_count: 2,
    group_type: 'AI',
    ai_query: null,
    ai_source_text: null,
    ai_applied_conditions: null,
    members_refreshed_at: null,
    last_sent_at: null,
    created_at: new Date(),
    updated_at: new Date(),
  }
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_recipient_groups') && sql.includes('archived_at')) {
        return { rowCount: 1, rows: [legacyRow] }
      }
      if (sql.includes('sms_recipient_group_members')) {
        return { rowCount: 2, rows: [{ customer_id: 10 }, { customer_id: 11 }] }
      }
      if (sql.includes('FROM customers') && sql.includes('sms_opt_out')) {
        return {
          rowCount: 2,
          rows: [
            { id: 10, name: 'A', phone: '01011112222', sms_opt_out: false },
            { id: 11, name: 'B', phone: '01022223333', sms_opt_out: false },
          ],
        }
      }
      if (sql.includes('FROM sms_opt_outs')) {
        return { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }
  const result = await loadSmsRecipientGroupMembers(executor, { tenantId: 1, userId: 'u1' }, 50)
  assert.equal(result.legacyStaticMembers, true)
  assert.equal(result.customerIds.length, 2)
  assert.equal(result.customers.length, 2)
})

test('resolveAiSmsGroupMembers loads static members when ai_query missing', async () => {
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM users') && sql.includes('ga_id')) {
        return { rowCount: 1, rows: [{ id: 'u1', ga_id: 10, role: 'user', username: 'u' }] }
      }
      if (sql.includes('FROM user_memberships')) {
        return {
          rowCount: 1,
          rows: [
            {
              membership_id: 1,
              tenant_id: 1,
              customer_access: 'own',
              membership_rbac_role: 'user',
              membership_type: 'agent',
              tenant_industry_code: 'insurance',
              tenant_code: 'ga',
              legacy_ga_id: 10,
            },
          ],
        }
      }
      if (sql.includes('sms_recipient_group_members')) {
        return { rowCount: 1, rows: [{ customer_id: 99 }] }
      }
      if (sql.includes('FROM customers')) {
        return {
          rowCount: 1,
          rows: [{ id: 99, name: 'Z', phone: '01099990000', sms_opt_out: false }],
        }
      }
      if (sql.includes('FROM sms_opt_outs')) {
        return { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }
  const resolved = await resolveAiSmsGroupMembers(
    executor,
    { tenantId: 1, userId: 'u1', gaId: 10 },
    { id: 50, group_type: 'AI', ai_query: null },
    { persistSnapshot: false },
  )
  assert.equal(resolved.legacyStaticMembers, true)
  assert.deepEqual(resolved.customerIds, [99])
})