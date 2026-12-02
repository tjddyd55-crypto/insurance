import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  evaluateStaffDeleteDependencyBlockers,
  formatStaffDeleteBlockedMessage,
  quotePgIdent,
  StaffDeleteBlockedError,
  runGaStaffHardDeleteOnClient,
} from './gaStaffHardDeleteService.js'
import { GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST } from '../lib/gaStaffHardDeleteAllowlist.js'

describe('gaStaffHardDeleteService', () => {
  it('evaluateStaffDeleteDependencyBlockers: allowlist 테이블 참조는 무시', () => {
    const fkRows = [{ tableName: 'user_auth_sessions', columnName: 'user_id' }]
    const counts = new Map([['user_auth_sessions:user_id', 3]])
    assert.equal(evaluateStaffDeleteDependencyBlockers(fkRows, counts).length, 0)
  })

  it('evaluateStaffDeleteDependencyBlockers: customers 참조 시 차단', () => {
    const fkRows = [{ tableName: 'customers', columnName: 'user_id' }]
    const counts = new Map([['customers:user_id', 1]])
    const blockers = evaluateStaffDeleteDependencyBlockers(fkRows, counts)
    assert.equal(blockers.length, 1)
    assert.equal(blockers[0].table, 'customers')
    assert.equal(blockers[0].count, 1)
  })

  it('evaluateStaffDeleteDependencyBlockers: users.invited_by_user_id 차단', () => {
    const fkRows = [{ tableName: 'users', columnName: 'invited_by_user_id' }]
    const counts = new Map([['users:invited_by_user_id', 2]])
    const blockers = evaluateStaffDeleteDependencyBlockers(fkRows, counts)
    assert.equal(blockers.length, 1)
    assert.equal(blockers[0].classification, '초대한 계정 참조')
  })

  it('evaluateStaffDeleteDependencyBlockers: SET NULL 컬럼 참조도 차단', () => {
    const fkRows = [{ tableName: 'todos', columnName: 'assignee_user_id' }]
    const counts = new Map([['todos:assignee_user_id', 1]])
    assert.equal(evaluateStaffDeleteDependencyBlockers(fkRows, counts).length, 1)
  })

  it('formatStaffDeleteBlockedMessage', () => {
    const msg = formatStaffDeleteBlockedMessage([
      { table: 'customers', column: 'user_id', count: 2, classification: '업무·연관 데이터' },
    ])
    assert.match(msg, /연결된 데이터/)
    assert.match(msg, /customers: 2건/)
  })

  it('quotePgIdent rejects unsafe identifiers', () => {
    assert.throws(() => quotePgIdent('users;drop'), /unsafe_sql_ident/)
  })

  it('allowlist 상수에 계정 전용 테이블 포함', () => {
    assert.ok(GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST.has('user_auth_sessions'))
    assert.ok(GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST.has('sms_verification_codes'))
    assert.equal(GA_STAFF_DELETE_ACCOUNT_DATA_ALLOWLIST.has('customers'), false)
  })

  it('runGaStaffHardDeleteOnClient: 업무 데이터 있으면 StaffDeleteBlockedError', async () => {
    const targetId = 'staff-1'
    const calls = []
    const client = {
      async query(sql, params) {
        calls.push({ sql, params })
        if (/FROM users[\s\S]*FOR UPDATE/.test(sql)) {
          return {
            rowCount: 1,
            rows: [{ id: targetId, username: 'staff_a', role: 'GA_STAFF', ga_id: 10, display_name: '테스트' }],
          }
        }
        if (sql.includes('pg_constraint')) {
          return {
            rows: [{ table_name: 'customers', column_name: 'user_id', on_delete_code: 'c' }],
          }
        }
        if (sql.includes('FROM "customers"')) {
          return { rows: [{ c: 1 }] }
        }
        if (sql.includes('UPDATE user_auth_sessions')) {
          return { rowCount: 0 }
        }
        return { rowCount: 0, rows: [] }
      },
    }

    await assert.rejects(
      () =>
        runGaStaffHardDeleteOnClient(client, {
          actorUserId: 'admin-1',
          actorRole: 'GA_ADMIN',
          actorGaId: 10,
          targetUserId: targetId,
        }),
      (err) => err instanceof StaffDeleteBlockedError,
    )
    assert.equal(calls.some((c) => c.sql.trim().startsWith('DELETE FROM users')), false)
  })

  it('runGaStaffHardDeleteOnClient: allowlist만 있으면 DELETE users 실행', async () => {
    const targetId = 'staff-2'
    let deleted = false
    const client = {
      async query(sql, params) {
        if (/FROM users[\s\S]*FOR UPDATE/.test(sql)) {
          return {
            rowCount: 1,
            rows: [{ id: targetId, username: 'reuse_me', role: 'GA_STAFF', ga_id: 10, display_name: '' }],
          }
        }
        if (sql.includes('pg_constraint')) {
          return {
            rows: [
              { table_name: 'user_auth_sessions', column_name: 'user_id', on_delete_code: 'c' },
              { table_name: 'customers', column_name: 'user_id', on_delete_code: 'c' },
            ],
          }
        }
        if (sql.includes('FROM "customers"')) {
          return { rows: [{ c: 0 }] }
        }
        if (sql.includes('FROM "user_auth_sessions"')) {
          return { rows: [{ c: 1 }] }
        }
        if (sql.includes('DELETE FROM "user_auth_sessions"')) {
          return { rowCount: 1 }
        }
        if (sql.trim() === 'DELETE FROM users WHERE id = $1') {
          deleted = true
          return { rowCount: 1 }
        }
        if (sql.includes('INSERT INTO security_audit_logs')) {
          return { rowCount: 1 }
        }
        if (sql.includes('UPDATE user_auth_sessions')) {
          return { rowCount: 1 }
        }
        return { rowCount: 0, rows: [] }
      },
    }

    const result = await runGaStaffHardDeleteOnClient(client, {
      actorUserId: 'admin-1',
      actorRole: 'GA_ADMIN',
      actorGaId: 10,
      targetUserId: targetId,
    })
    assert.equal(deleted, true)
    assert.equal(result.deletedUsername, 'reuse_me')
  })

  it('runGaStaffHardDeleteOnClient: 자기 자신 삭제 거부', async () => {
    await assert.rejects(
      () =>
        runGaStaffHardDeleteOnClient(
          { query: async () => ({ rowCount: 0, rows: [] }) },
          {
            actorUserId: 'same',
            actorRole: 'GA_ADMIN',
            actorGaId: 10,
            targetUserId: 'same',
          },
        ),
      (err) => err?.code === 'SELF_DELETE_FORBIDDEN',
    )
  })
})