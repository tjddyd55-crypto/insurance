import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deviceContactPhone, importDeviceContacts } from './importDeviceContacts.js'

test('normalizes Korean country code and preserves foreign numbers', () => {
  assert.equal(deviceContactPhone('+82 10-1234-5678'), '01012345678')
  assert.equal(deviceContactPhone('+1 202 555 0123'), '12025550123')
  assert.equal(deviceContactPhone('123'), null)
})

test('keeps owner isolation, excludes duplicates, and creates a blocked uncontracted contact', async () => {
  let released = false
  const inserts = []
  const queries = []
  const labelInserts = []
  const client = {
    async query(sql, params) {
      queries.push(sql)
      if (sql.includes('SELECT phone')) {
        assert.deepEqual(params, ['a', 4])
        assert.match(sql, /owner_user_id = \$1 AND tenant_id = \$2/)
        return { rows: [{ phone: '010-1234-5678' }] }
      }
      if (sql.includes('INSERT INTO customers')) {
        assert.match(sql, /'UNCONTRACTED', true/)
        inserts.push(params)
        return { rows: [{ id: 42 }] }
      }
      if (sql.includes('INSERT INTO customer_custom_fields')) labelInserts.push(params)
      return { rows: [] }
    },
    release() { released = true },
  }
  const results = await importDeviceContacts({ connect: async () => client },
    { userId: 'a', gaId: 3, tenantId: 4 }, [
      { name: 'Existing', phone: '+82 10 1234 5678', labels: ['기존 고객 수정 금지'] },
      { name: 'New', phone: '010-9876-5432', labels: ['동호회', ' 업무 ', '동호회'] },
      { name: 'Repeat', phone: '01098765432', labels: ['중복 고객 수정 금지'] },
      { name: '', phone: '01055551111' },
    ])
  assert.deepEqual(results.map((row) => row.status), ['duplicate', 'created', 'duplicate', 'invalid'])
  assert.deepEqual(inserts, [['a', 3, 4, 'New', '01098765432']])
  assert.deepEqual(labelInserts, [[42, 'a', 3, ['동호회', '업무']]])
  assert.match(queries[1], /pg_advisory_xact_lock/)
  assert.equal(queries.at(-1), 'COMMIT')
  assert.equal(released, true)
})
