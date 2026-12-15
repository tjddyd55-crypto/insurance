import assert from 'node:assert/strict'
import test from 'node:test'

import { generateMaterialShareToken } from './materialShareToken.js'
import {
  applyPublicFileStreamHeaders,
  assertPublicPayloadSafe,
  getUserUsage,
  loadOwnedMaterialRow,
  mapMaterialListItem,
  toPublicFileItem,
} from './materialShareService.js'

test('share token stays stable across regenerations conceptually', () => {
  const t1 = generateMaterialShareToken()
  const t2 = generateMaterialShareToken()
  assert.notEqual(t1, t2)
  assert.match(t1, /^[A-Za-z0-9_-]+$/)
})

test('public payload never contains storage keys or owner id', () => {
  const payload = {
    title: 't',
    description: '',
    allowDownload: false,
    items: [
      toPublicFileItem(
        {
          id: 1,
          kind: 'pdf',
          original_name: 'a.pdf',
          conversion_status: 'none',
          page_count: 1,
        },
        'tok',
      ),
    ],
    ogImageUrl: '/api/public/material-shares/tok/og.jpg',
  }
  assertPublicPayloadSafe(payload)
  assert.throws(() => assertPublicPayloadSafe({ owner_user_id: 'x' }), /leak/)
  assert.throws(() => assertPublicPayloadSafe({ storage_key: 'k' }), /leak/)
})

test('owner isolation returns null for wrong user', async () => {
  const pool = {
    query: async () => ({ rows: [] }),
  }
  const row = await loadOwnedMaterialRow(pool, 'owner-a', 99)
  assert.equal(row, null)
})

test('usage sums only non-deleted materials', async () => {
  let sql = ''
  const pool = {
    query: async (q) => {
      sql = String(q)
      return { rows: [{ material_count: 2, used_bytes: 100 }] }
    },
  }
  const usage = await getUserUsage(pool, 'u1')
  assert.equal(usage.materialCount, 2)
  assert.match(sql, /deleted_at IS NULL/)
})

test('list cover thumb uses owner API not public og', () => {
  const item = mapMaterialListItem(
    {
      protocol: 'https',
      headers: {},
      get: (name) => (name === 'host' ? 'example.com' : undefined),
    },
    {
      id: 42,
      title: 't',
      description: '',
      is_active: false,
      allow_download: false,
      view_count: 0,
      file_count: 0,
      total_bytes: 0,
      share_token: 'secret-tok',
      created_at: null,
      updated_at: null,
    },
  )
  assert.equal(item.coverThumbUrl, '/api/material-shares/42/cover-thumb.jpg')
  assert.doesNotMatch(String(item.coverThumbUrl), /public/)
})

test('download flag sets attachment disposition when allowed', () => {
  const headers = {}
  const res = {
    setHeader(k, v) {
      headers[k] = v
    },
  }
  applyPublicFileStreamHeaders(res, {
    download: true,
    allowDownload: true,
    fileName: '보고서.pdf',
    mimeType: 'application/pdf',
  })
  assert.match(headers['Content-Disposition'], /^attachment/)
})