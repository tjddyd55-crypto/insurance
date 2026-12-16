import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mapJobStatusToClaimFaxStatus,
  syncClaimFaxStatusForRequest,
} from './faxClaimStatusSync.js'
import {
  isTransientFaxFailure,
  retryBackoffMinutes,
} from './faxTransient.js'
import { scheduleAutoRetryIfNeeded } from './faxAutoRetry.js'
import {
  buildFaxSendFailedReferenceId,
  notifyFaxSendFailedIfNeeded,
  parseFaxSendFailedCaseId,
} from './faxNotifications.js'
import { finish, enqueue } from './service.js'
import { buildClaimRequestGeneratedDocumentStorageKey } from '../insurance-claim/storage/claimDocumentStorage.js'
import { current } from './service.js'
import { USER_NOTIFICATION_TYPES } from '../notifications/userNotificationTypes.js'
import { mapPopbillFaxResult } from './popbillProvider.js'
import { mapLguplusFaxResult } from './lguplusProvider.js'

test('mapJobStatusToClaimFaxStatus covers in-progress and terminals', () => {
  assert.equal(mapJobStatusToClaimFaxStatus('QUEUED'), 'sending')
  assert.equal(mapJobStatusToClaimFaxStatus('SENDING'), 'sending')
  assert.equal(mapJobStatusToClaimFaxStatus('SUCCESS'), 'sent')
  assert.equal(mapJobStatusToClaimFaxStatus('PARTIAL_SUCCESS'), 'sent')
  assert.equal(mapJobStatusToClaimFaxStatus('FAILED'), 'failed')
  assert.equal(mapJobStatusToClaimFaxStatus('CANCELED'), 'failed')
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
  assert.equal(mapJobStatusToClaimFaxStatus('UNKNOWN', old), 'failed')
  const recent = new Date().toISOString()
  assert.equal(mapJobStatusToClaimFaxStatus('UNKNOWN', recent), 'sending')
})

test('syncClaimFaxStatusForRequest uses latest job only', async () => {
  const updates = []
  const db = {
    query: async (sql, params) => {
      updates.push({ sql, params })
      if (sql.includes('FROM fax_jobs')) {
        return { rows: [{ status: 'SUCCESS', created_at: new Date() }] }
      }
      return { rows: [] }
    },
  }
  await syncClaimFaxStatusForRequest(db, 99)
  assert.ok(updates.some((u) => u.sql.includes('UPDATE insurance_claim_requests')))
  assert.equal(updates.find((u) => u.sql.includes('UPDATE insurance_claim_requests'))?.params[1], 'sent')
})

test('transient retry rules by provider', () => {
  assert(isTransientFaxFailure('lguplus', { providerStatus: '103' }, {}))
  assert(!isTransientFaxFailure('lguplus', { providerStatus: '107' }, {}))
  assert(!isTransientFaxFailure('popbill', { providerStatus: '503' }, {}))
  assert(isTransientFaxFailure('mock', { transient: true }, { scenario: 'success' }))
  assert.equal(retryBackoffMinutes(1), 5)
  assert.equal(retryBackoffMinutes(2), 15)
})

test('popbill unmapped failure includes result code', () => {
  const mapped = mapPopbillFaxResult({ state: 3, result: 12345 }, 2)
  assert.equal(mapped.status, 'FAILED')
  assert.match(mapped.reason, /코드 12345/)
})

test('lguplus 999 uses 기타 오류 message', () => {
  const mapped = mapLguplusFaxResult({ tr_sendstat: '2', tr_rsltstat: '999' }, 2)
  assert.equal(mapped.reason, '팩스 전송에 실패했습니다. (기타 오류)')
})

test('finish is idempotent on terminal jobs', async () => {
  let updates = 0
  const db = {
    query: async () => {
      updates += 1
      return { rows: [] }
    },
  }
  await finish(db, { id: 'x', provider: 'mock', status: 'SUCCESS', pages: 1, unit: 0, request_id: 1 }, {
    status: 'FAILED',
    sent: 0,
  })
  assert.equal(updates, 0)
})

test('notifyFaxSendFailedIfNeeded is once per job', async () => {
  const state = { notified: 0, inserts: 0 }
  const jobId = randomUUID()
  const db = {
    query: async (sql) => {
      if (sql.includes('failure_notified_at')) {
        state.notified += 1
        return state.notified === 1 ? { rows: [{ id: jobId, actor: 'u1', ga_id: 1, case_id: 9, company: 'A사', reason: '통화 중' }] } : { rows: [] }
      }
      if (sql.includes('INSERT INTO notifications')) {
        state.inserts += 1
        return { rows: [{ id: 'n1' }] }
      }
      return { rows: [] }
    },
  }
  const job = { id: jobId, status: 'FAILED', created_at: new Date() }
  await notifyFaxSendFailedIfNeeded(db, job)
  await notifyFaxSendFailedIfNeeded(db, job)
  assert.equal(state.inserts, 1)
})

test('notify uses FAX_SEND_FAILED type and case reference', async () => {
  let type = ''
  let referenceId = ''
  let message = ''
  const jobId = randomUUID()
  const db = {
    query: async (sql, params) => {
      if (sql.includes('failure_notified_at')) {
        return {
          rows: [{ id: jobId, actor: 'u1', ga_id: 1, case_id: 9, company: 'B사', reason: '실패' }],
        }
      }
      if (sql === 'SAVEPOINT fax_notify' || sql === 'RELEASE SAVEPOINT fax_notify') {
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO notifications')) {
        type = params[2]
        referenceId = params[3]
        message = params[4]
        return { rows: [] }
      }
      return { rows: [] }
    },
  }
  await notifyFaxSendFailedIfNeeded(db, { id: jobId, status: 'FAILED' })
  assert.equal(type, USER_NOTIFICATION_TYPES.FAX_SEND_FAILED)
  assert.equal(referenceId, buildFaxSendFailedReferenceId(9, jobId))
  assert.equal(parseFaxSendFailedCaseId(referenceId), 9)
  assert.doesNotMatch(message, /\/insurance-claim\//)
})

test('notify insert failure rolls back savepoint only', async () => {
  const jobId = randomUUID()
  const steps = []
  const db = {
    query: async (sql) => {
      steps.push(sql)
      if (sql.includes('failure_notified_at')) {
        return {
          rows: [{ id: jobId, actor: 'u1', ga_id: 1, case_id: 1, company: 'C', reason: 'x' }],
        }
      }
      if (sql.includes('INSERT INTO notifications')) {
        throw Object.assign(new Error('db'), { code: '23505' })
      }
      return { rows: [] }
    },
  }
  await notifyFaxSendFailedIfNeeded(db, { id: jobId, status: 'FAILED' })
  assert.ok(steps.some((s) => s === 'SAVEPOINT fax_notify'))
  assert.ok(steps.some((s) => s === 'ROLLBACK TO SAVEPOINT fax_notify'))
})

function sampleCaseRow() {
  const storageKey = buildClaimRequestGeneratedDocumentStorageKey({
    userId: 'owner',
    claimRequestId: 10,
    documentType: 'full',
    generation: 1,
  })
  return {
    gaId: 1,
    id: 2,
    customerId: 3,
    createdBy: 'owner',
    requests: [
      {
        id: 10,
        generated: true,
        pdfStale: false,
        insuranceCompanyId: 1,
        companyName: 'C',
        generatedDocumentMetadata: {
          generation: 1,
          generatedAt: '2026-01-01T00:00:00.000Z',
          documents: [{ kind: 'full', storageKey, pageCount: 2 }],
          signatureFingerprint: 'a',
          attachmentFingerprint: 'b',
        },
      },
    ],
  }
}

test('enqueue rejects SUCCESS resend without confirmDuplicate', async () => {
  const config = {
    provider: 'mock',
    enabled: true,
    blocked: [],
    scenario: 'success',
    unit: 10,
    grants: [],
    limit: 0,
    userLimit: 0,
  }
  const row = sampleCaseRow()
  const doc = current(row)[0]
  const lastId = randomUUID()
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM fax_jobs') && sql.includes('ORDER BY created_at DESC')) {
        return { rows: [{ id: lastId, status: 'SUCCESS' }] }
      }
      return { rows: [] }
    },
  }
  await assert.rejects(
    () =>
      enqueue(
        db,
        row,
        'team-user',
        [
          {
            request: doc.request,
            revision: doc.revision,
            recipient: '0212345678',
            previous: lastId,
            resend: true,
          },
        ],
        config,
        async () => Buffer.from('%PDF-1.4'),
      ),
    (e) => e.faxStatus === 409,
  )
})

test('enqueue rejects PARTIAL_SUCCESS resend without confirmDuplicate', async () => {
  const config = {
    provider: 'mock',
    enabled: true,
    blocked: [],
    scenario: 'success',
    unit: 10,
    grants: [],
    limit: 0,
    userLimit: 0,
  }
  const row = sampleCaseRow()
  const doc = current(row)[0]
  const lastId = randomUUID()
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM fax_jobs')) {
        return { rows: [{ id: lastId, status: 'PARTIAL_SUCCESS' }] }
      }
      return { rows: [] }
    },
  }
  await assert.rejects(
    () =>
      enqueue(
        db,
        row,
        'u',
        [
          {
            request: doc.request,
            revision: doc.revision,
            recipient: '0212345678',
            previous: lastId,
            resend: true,
          },
        ],
        config,
        async () => Buffer.from('%PDF-1.4'),
      ),
    (e) =>
      e.faxStatus === 409 &&
      /보험사 수신 여부/.test(e.message),
  )
})

test('enqueue rejects scheduled auto-retry without cancel', async () => {
  const config = {
    provider: 'mock',
    enabled: true,
    blocked: [],
    scenario: 'success',
    unit: 10,
    grants: [],
    limit: 0,
    userLimit: 0,
  }
  const row = sampleCaseRow()
  const doc = current(row)[0]
  const lastId = randomUUID()
  const future = new Date(Date.now() + 3600_000).toISOString()
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM fax_jobs')) {
        return {
          rows: [
            {
              id: lastId,
              status: 'QUEUED',
              next_retry_at: future,
              completed_at: null,
            },
          ],
        }
      }
      return { rows: [] }
    },
  }
  await assert.rejects(
    () =>
      enqueue(
        db,
        row,
        'u',
        [
          {
            request: doc.request,
            revision: doc.revision,
            recipient: '0212345678',
            previous: lastId,
            resend: true,
            confirmDuplicate: true,
          },
        ],
        config,
        async () => Buffer.from('%PDF-1.4'),
      ),
    (e) => e.faxStatus === 409 && /자동 재시도/.test(e.message),
  )
})

test('enqueue cancelScheduledRetry proceeds', async () => {
  const config = {
    provider: 'mock',
    enabled: true,
    blocked: [],
    scenario: 'success',
    unit: 10,
    grants: [],
    limit: 0,
    userLimit: 0,
  }
  const row = sampleCaseRow()
  const doc = current(row)[0]
  const lastId = randomUUID()
  const future = new Date(Date.now() + 3600_000).toISOString()
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM fax_jobs')) {
        return {
          rows: [
            {
              id: lastId,
              status: 'QUEUED',
              next_retry_at: future,
              completed_at: null,
            },
          ],
        }
      }
      if (sql.includes('UPDATE fax_jobs SET status=\'CANCELED\'')) {
        return { rows: [{ id: lastId }] }
      }
      if (sql.includes('INSERT INTO fax_jobs')) {
        return { rows: [{ id: randomUUID() }] }
      }
      return { rows: [] }
    },
  }
  const result = await enqueue(
    db,
    row,
    'u',
    [
      {
        request: doc.request,
        revision: doc.revision,
        recipient: '0212345678',
        previous: lastId,
        resend: true,
        cancelScheduledRetry: true,
      },
    ],
    config,
    async () => Buffer.from('%PDF-1.4'),
  )
  assert.ok(result.batch)
})

test('enqueue rejects while previous job in progress', async () => {
  const config = {
    provider: 'mock',
    enabled: true,
    blocked: [],
    scenario: 'success',
    unit: 10,
    grants: [],
    limit: 0,
    userLimit: 0,
  }
  const row = sampleCaseRow()
  const doc = current(row)[0]
  const lastId = randomUUID()
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM fax_jobs') && sql.includes('ORDER BY created_at DESC')) {
        return { rows: [{ id: lastId, status: 'SENDING' }] }
      }
      return { rows: [] }
    },
  }
  await assert.rejects(
    () =>
      enqueue(
        db,
        row,
        'u',
        [
          {
            request: doc.request,
            revision: doc.revision,
            recipient: '0212345678',
            previous: lastId,
            resend: true,
          },
        ],
        config,
        async () => Buffer.from('%PDF-1.4'),
      ),
    (e) => e.faxStatus === 409 && /진행 중/.test(e.message),
  )
})

test('worker SQL includes next_retry_at guard', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('./service.js', import.meta.url), 'utf8')
  assert.match(src, /next_retry_at IS NULL OR next_retry_at<=now\(\)/)
  assert.match(src, /LIMIT 20/)
  assert.match(src, /lastAbandonStaleUnknownAt/)
  assert.match(src, /provider_status='RESULT_UNKNOWN'/)
})

test('scheduleAutoRetryIfNeeded skips stale revision', async () => {
  const db = { query: async () => ({ rows: [] }) }
  const ok = await scheduleAutoRetryIfNeeded(
    db,
    {
      id: randomUUID(),
      status: 'FAILED',
      provider: 'mock',
      auto_retry: 0,
      ga_id: 1,
      case_id: 1,
      customer_id: 1,
      request_id: 1,
      revision: 'old',
      file_key: 'k',
      scenario: 'busy',
    },
    { transient: true },
  )
  assert.equal(ok, false)
})