import assert from 'node:assert/strict'
import test from 'node:test'

import {
  enqueueMaterialShareThumbRegeneration,
  runtimeEnqueueThumbBackfill,
} from './materialShareThumbEnqueue.js'

function makeRenderableFile(overrides = {}) {
  return {
    id: 1,
    kind: 'pdf',
    thumb_storage_key: 'thumb.jpg',
    thumb_status: 'done',
    conversion_status: 'none',
    ...overrides,
  }
}

test('thumb backfill skips files that already have a thumbnail key', async () => {
  let sql = ''
  const pool = {
    query: async (q) => {
      sql = String(q)
      return { rowCount: 0 }
    },
  }
  await runtimeEnqueueThumbBackfill(pool)
  assert.match(sql, /thumb_storage_key IS NULL/)
})

test('regenerate with all:false skips completed thumbs', async () => {
  const updates = []
  const pool = {
    query: async (q, params) => {
      const text = String(q)
      if (text.includes('SELECT * FROM material_share_files')) {
        return { rows: [makeRenderableFile()] }
      }
      if (text.includes('thumb_status = \'pending\'')) {
        updates.push(params)
      }
      return { rowCount: 1 }
    },
  }
  const count = await enqueueMaterialShareThumbRegeneration(pool, 9, { all: false })
  assert.equal(count, 0)
  assert.equal(updates.length, 0)
})

test('regenerate with all:true re-queues files that already have thumbs', async () => {
  const updates = []
  const pool = {
    query: async (q, params) => {
      const text = String(q)
      if (text.includes('SELECT * FROM material_share_files')) {
        return { rows: [makeRenderableFile({ id: 42 })] }
      }
      if (text.includes('thumb_status = \'pending\'')) {
        updates.push(params)
      }
      return { rowCount: 1 }
    },
  }
  const count = await enqueueMaterialShareThumbRegeneration(pool, 9, { all: true })
  assert.equal(count, 1)
  assert.equal(updates.length, 1)
  assert.equal(updates[0][0], 42)
  assert.equal(updates[0][1], true)
})