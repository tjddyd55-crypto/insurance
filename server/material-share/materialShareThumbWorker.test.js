import assert from 'node:assert/strict'
import test from 'node:test'

import {
  claimNextThumbJob,
  reclaimStaleThumbJobs,
  THUMB_MAX_ATTEMPTS,
} from './materialShareThumbWorker.js'

test('thumb reclaim marks stale processing as pending below attempt cap', async () => {
  let sql = ''
  const pool = {
    query: async (q) => {
      sql = String(q)
      return { rowCount: 1 }
    },
  }
  await reclaimStaleThumbJobs(pool)
  assert.match(sql, /thumb_status = 'processing'/)
  assert.match(sql, /thumb_attempts >=/)
})

test('claim uses SKIP LOCKED and attempts cap', async () => {
  const calls = []
  const client = {
    query: async (q, params) => {
      calls.push({ q: String(q), params })
      if (String(q) === 'BEGIN' || String(q) === 'COMMIT') return { rows: [] }
      if (String(q).includes('FOR UPDATE SKIP LOCKED')) {
        return { rows: [{ id: 7, kind: 'html', material_id: 1 }] }
      }
      return { rows: [] }
    },
    release() {},
  }
  const pool = {
    connect: async () => client,
    query: async () => ({ rowCount: 0 }),
  }
  const job = await claimNextThumbJob(pool)
  assert.equal(job.id, 7)
  assert.ok(calls.some((c) => c.q.includes('SKIP LOCKED')))
  assert.deepEqual(calls.find((c) => c.q.includes('SKIP LOCKED'))?.params, [THUMB_MAX_ATTEMPTS])
})