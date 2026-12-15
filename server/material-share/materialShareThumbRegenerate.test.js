import assert from 'node:assert/strict'
import test from 'node:test'

import {
  adminEnqueueMaterialShareThumbBackfill,
  regenerateMaterialShareFileThumb,
  regenerateMaterialShareThumbs,
} from './materialShareService.js'

test('regenerate defaults to all:true so existing thumbs are re-queued', async () => {
  const updates = []
  const pool = {
    query: async (q, params) => {
      const text = String(q)
      if (text.includes('FROM material_shares')) {
        return { rows: [{ id: 1, owner_user_id: 'owner-a' }] }
      }
      if (text.includes('SELECT * FROM material_share_files')) {
        return {
          rows: [
            {
              id: 3,
              kind: 'pdf',
              thumb_storage_key: 'k/thumb.jpg',
              thumb_status: 'done',
              conversion_status: 'none',
            },
          ],
        }
      }
      if (text.includes('thumb_status = \'pending\'')) {
        updates.push(params)
      }
      return { rowCount: 1 }
    },
  }
  const result = await regenerateMaterialShareThumbs(pool, 'owner-a', 1)
  assert.equal(result?.enqueued, 1)
  assert.equal(updates.length, 1)
})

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