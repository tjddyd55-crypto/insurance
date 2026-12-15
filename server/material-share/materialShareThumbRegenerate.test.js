import assert from 'node:assert/strict'
import test from 'node:test'

import {
  adminEnqueueMaterialShareThumbBackfill,
  regenerateMaterialShareFileThumb,
  regenerateMaterialShareThumbs,
} from './materialShareService.js'

test('regenerate owner isolation returns null for wrong user', async () => {
  const pool = {
    query: async () => ({ rows: [] }),
  }
  const result = await regenerateMaterialShareThumbs(pool, 'other-user', 1)
  assert.equal(result, null)
  const fileResult = await regenerateMaterialShareFileThumb(pool, 'other-user', 1, 2)
  assert.equal(fileResult, null)
})

test('admin backfill only enqueues via UPDATE not delete', async () => {
  let sql = ''
  const pool = {
    query: async (q) => {
      sql = String(q)
      return { rowCount: 3 }
    },
  }
  const out = await adminEnqueueMaterialShareThumbBackfill(pool)
  assert.equal(out.enqueued, 3)
  assert.match(sql, /thumb_status = 'pending'/)
  assert.doesNotMatch(sql, /\bDELETE FROM\b/i)
})