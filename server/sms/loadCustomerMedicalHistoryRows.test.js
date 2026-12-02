import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { loadCustomerMedicalHistoryRows } from './loadCustomerMedicalHistoryRows.js'

const scope = { userId: 'user-uuid-1', tenantId: 42 }

test('loadCustomerMedicalHistoryRows는 테넌트·담당자 스코프 조건과 바인딩으로 systemQuery 경로를 탄다', async () => {
  let capturedSql = ''
  let capturedParams = null
  const executor = {
    query: async (sql, params) => {
      capturedSql = String(sql)
      capturedParams = params
      return {
        rows: [
          { id: 10, notes: {}, medical: '' },
        ],
      }
    },
  }

  const rows = await loadCustomerMedicalHistoryRows(executor, scope, [10, 10, -1, 0])

  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 10)

  assert.match(capturedSql, /INNER JOIN users u ON u\.id = c\.user_id/i)
  assert.match(capturedSql, /INNER JOIN tenants t ON t\.legacy_ga_id = u\.ga_id/i)
  assert.match(capturedSql, /c\.user_id = \$1/i)
  assert.match(capturedSql, /t\.id = \$2/i)
  assert.match(capturedSql, /c\.id = ANY\(\$3::int\[\]\)/i)
  assert.deepEqual(capturedParams, [scope.userId, scope.tenantId, [10]])
  assert.doesNotMatch(capturedSql, /FROM customers WHERE id = ANY/i)

  const loaderSource = readFileSync(new URL('./loadCustomerMedicalHistoryRows.js', import.meta.url), 'utf8')
  assert.match(loaderSource, /\bsystemQuery\b/)
  assert.doesNotMatch(loaderSource, /\bsafeQuery\b/)
})

test('빈 id 목록이면 DB를 호출하지 않는다', async () => {
  let called = false
  const executor = {
    query: async () => {
      called = true
      return { rows: [] }
    },
  }
  const rows = await loadCustomerMedicalHistoryRows(executor, scope, [])
  assert.deepEqual(rows, [])
  assert.equal(called, false)
})