import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clearAiSmsGroupCachesForTests,
  createAiSmsGroupPreviewToken,
  verifyAiSmsGroupPreviewToken,
} from './aiSmsGroupPreviewToken.js'
import { compileAiSmsGroupQuery } from './aiSmsGroupQueryCompile.js'
import {
  assertSmsRecipientGroupForRecurringTarget,
  createSmsRecipientGroup,
  mapGroupRow,
  updateSmsRecipientGroup,
} from './smsRecipientGroupService.js'
import { resolveAiRecurringTargetCustomers } from './smsAiRecurringTargetResolver.js'
import { createAiRecurringRule } from './smsAiRecurringRuleService.js'
import { buildSmsSemanticSearchAuthContext } from './aiSmsGroupSemanticAuth.js'

test('preview token stores query payload server-side', () => {
  clearAiSmsGroupCachesForTests()
  const payload = {
    sourceText: '40대 남성',
    aiQuery: { version: 1, customerQuery: { filters: [], anyOf: [] } },
  }
  const { token } = createAiSmsGroupPreviewToken(
    { userId: 'u1', tenantId: 1, customerIds: [10], querySavePayload: payload },
    { SMS_AI_GROUP_PREVIEW_SECRET: 't' },
  )
  const verified = verifyAiSmsGroupPreviewToken(token, { userId: 'u1', tenantId: 1, customerIds: [10] }, {
    SMS_AI_GROUP_PREVIEW_SECRET: 't',
  })
  assert.equal(verified.ok, true)
  assert.deepEqual(verified.querySavePayload?.sourceText, '40대 남성')
})

test('compileAiSmsGroupQuery rejects empty filters', () => {
  const result = compileAiSmsGroupQuery(
    { logic: 'AND', filters: [], anyOf: [], sort: [], limit: 20 },
    { nlText: '안녕', todayYmd: '2026-12-08', env: {} },
  )
  assert.equal(result.ok, false)
  assert.equal(result.code, 'NO_FILTERS')
})

test('createSmsRecipientGroup AI internal options set group type fields', async () => {
  const calls = []
  const executor = {
    query: async (text, params) => {
      calls.push({ text: String(text), params })
      if (String(text).includes('INSERT INTO sms_recipient_groups')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 99,
              name: 'G',
              description: 'd',
              recipient_count: 0,
              group_type: 'AI',
              ai_source_text: '조건',
              ai_query: { version: 1, customerQuery: { filters: [] } },
              ai_applied_conditions: ['a'],
              ai_query_saved_at: new Date(),
              members_refreshed_at: new Date(),
              last_sent_at: null,
              created_at: new Date(),
              updated_at: new Date(),
            },
          ],
        }
      }
      if (String(text).includes('sms_recipient_group_members')) {
        return { rowCount: 1, rows: [] }
      }
      if (String(text).includes('UPDATE sms_recipient_groups')) {
        return { rowCount: 1, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }

  const row = await createSmsRecipientGroup(
    executor,
    { tenantId: 1, userId: 'u1' },
    { name: 'G', description: 'd', customerIds: [1] },
    {
      groupType: 'AI',
      aiFields: {
        sourceText: '조건',
        aiQuery: { version: 1, customerQuery: { filters: [] } },
        appliedConditions: ['a'],
        querySavedAt: '2026-12-08T00:00:00.000Z',
        membersRefreshedAt: '2026-12-08T00:00:00.000Z',
      },
    },
  )
  assert.equal(row.groupType, 'AI')
  assert.equal(row.conditionsSaved, true)
  const insert = calls.find((c) => c.text.includes('INSERT INTO sms_recipient_groups'))
  assert.ok(insert)
  assert.equal(insert.params[4], 'AI')
})

test('updateSmsRecipientGroup rejects customerIds patch on AI group', async () => {
  const executor = {
    query: async (text) => {
      if (String(text).includes('FROM sms_recipient_groups')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 5,
              name: 'AI G',
              description: '',
              recipient_count: 1,
              group_type: 'AI',
              ai_query: { version: 1, customerQuery: { filters: [{ field: 'customer.gender', operator: 'EQ', value: 'MALE' }], anyOf: [] } },
              ai_source_text: null,
              ai_applied_conditions: null,
              ai_query_saved_at: null,
              members_refreshed_at: null,
              last_sent_at: null,
              created_at: new Date(),
              updated_at: new Date(),
            },
          ],
        }
      }
      return { rowCount: 0, rows: [] }
    },
  }
  await assert.rejects(
    () => updateSmsRecipientGroup(executor, { tenantId: 1, userId: 'u1' }, 5, { customerIds: [2] }),
    (err) => err.status === 400 && /AI 그룹/.test(err.publicMessage),
  )
})

test('assertSmsRecipientGroupForRecurringTarget rejects other user group', async () => {
  const executor = {
    query: async () => ({ rowCount: 0, rows: [] }),
  }
  await assert.rejects(
    () => assertSmsRecipientGroupForRecurringTarget(executor, { tenantId: 1, userId: 'u1' }, 'manual_group', 77),
    (err) => err.status === 400,
  )
})

test('assertSmsRecipientGroupForRecurringTarget rejects manual target on AI group', async () => {
  const executor = {
    query: async () => ({
      rowCount: 1,
      rows: [{ id: 3, group_type: 'AI', name: 'x', description: '', recipient_count: 0 }],
    }),
  }
  await assert.rejects(
    () => assertSmsRecipientGroupForRecurringTarget(executor, { tenantId: 1, userId: 'u1' }, 'manual_group', 3),
    (err) => err.message === 'sms_ai_recurring_group_type_mismatch' && err.code === 'sms_ai_recurring_group_type_mismatch',
  )
})

test('resolveAiRecurringTargetCustomers throws on legacy type mismatch at send time', async () => {
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_recipient_groups') && sql.includes('group_type')) {
        return { rowCount: 1, rows: [{ id: 8, name: '수동', group_type: 'MANUAL', ai_query: null }] }
      }
      return { rowCount: 0, rows: [] }
    },
  }
  await assert.rejects(
    () =>
      resolveAiRecurringTargetCustomers(executor, { tenantId: 1, userId: 'u1' }, {
        targetType: 'ai_group',
        groupId: 8,
      }),
    (err) => err.message === 'sms_ai_recurring_group_type_mismatch',
  )
})

test('mapGroupRow — legacy AI without ai_query is conditionsSaved false', () => {
  const api = mapGroupRow({
    id: 1,
    name: 'old',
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
  })
  assert.equal(api.groupType, 'AI')
  assert.equal(api.conditionsSaved, false)
})

test('buildSmsSemanticSearchAuthContext blocks customerAccess none', async () => {
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM users')) {
        return { rowCount: 1, rows: [{ id: 'u1', ga_id: 10, role: 'user', username: 'u' }] }
      }
      if (sql.includes('FROM user_memberships')) {
        return {
          rowCount: 1,
          rows: [
            {
              membership_id: 1,
              tenant_id: 1,
              customer_access: 'none',
              membership_rbac_role: 'user',
              membership_type: 'agent',
              tenant_industry_code: 'insurance',
              tenant_code: 'ga',
              legacy_ga_id: 10,
            },
          ],
        }
      }
      return { rowCount: 0, rows: [] }
    },
  }
  const auth = await buildSmsSemanticSearchAuthContext(executor, { tenantId: 1, userId: 'u1', gaId: 10 })
  assert.equal(auth.blocked, true)
  assert.equal(auth.blockedReason, 'access_none')
})

test('createAiRecurringRule validates group ownership', async () => {
  const executor = {
    query: async (text) => {
      const sql = String(text)
      if (sql.includes('FROM sms_recipient_groups')) {
        return { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  }
  await assert.rejects(
    () =>
      createAiRecurringRule(executor, { tenantId: 2, userId: 'other' }, {
        ruleName: 'r',
        isActive: true,
        aiRecurring: {
          keywords: ['k'],
          scheduleType: 'weekly',
          sendTime: '10:00',
          weekdays: [1],
          startDate: '2026-01-01',
          senderNumberId: 1,
          targetType: 'manual_group',
          groupId: 50,
        },
      }),
    (err) => err.status === 400,
  )
})