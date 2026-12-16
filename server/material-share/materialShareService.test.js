import assert from 'node:assert/strict'
import test from 'node:test'

import { generateMaterialShareToken } from './materialShareToken.js'
import {
  applyPublicFileStreamHeaders,
  assertPublicPayloadSafe,
  getAdminMaterialShareUsage,
  getUserUsage,
  loadOwnedMaterialRow,
  mapMaterialListItem,
  MATERIAL_SHARE_ADMIN_TOP_USERS_SQL,
  resolvePublicMaterialShare,
  toPublicFileItem,
} from './materialShareService.js'
import { buildMaterialShareOgImageUrlForShare } from './materialSharePublicMeta.js'

test('share token stays stable across regenerations conceptually', () => {
  const t1 = generateMaterialShareToken()
  const t2 = generateMaterialShareToken()
  assert.notEqual(t1, t2)
  assert.match(t1, /^[A-Za-z0-9_-]+$/)
})

test('public payload never contains storage keys or owner id', () => {
  const item = toPublicFileItem(
    {
      id: 1,
      kind: 'pdf',
      original_name: 'a.pdf',
      conversion_status: 'none',
      page_count: 1,
      thumb_storage_key: 'k/thumb.jpg',
      thumb_updated_at: '2026-01-01T00:00:00.000Z',
    },
    'tok',
  )
  assert.equal('thumb_updated_at' in item, false)
  assert.equal('thumb_storage_key' in item, false)
  const payload = {
    title: 't',
    description: '',
    allowDownload: false,
    items: [item],
    ogImageUrl: '/api/public/material-shares/tok/og.jpg',
  }
  assertPublicPayloadSafe(payload)
  assert.throws(() => assertPublicPayloadSafe({ owner_user_id: 'x' }), /leak/)
  assert.throws(() => assertPublicPayloadSafe({ storage_key: 'k' }), /leak/)
})

test('resolvePublicMaterialShare loads thumb_updated_at for OG stamp', async () => {
  const token = 'PublicShareToken01'
  let filesSql = ''
  const thumbUpdatedAt = '2026-03-10T08:30:00.000Z'
  const pool = {
    query: async (q) => {
      const text = String(q)
      if (text.includes('material_share_settings')) {
        return {
          rows: [
            {
              enabled: true,
              per_user_quota_bytes: 1,
              max_file_bytes: 1,
              max_files_per_material: 1,
              max_materials_per_user: 1,
              allowed_types: ['pdf'],
              updated_at: null,
              updated_by: null,
            },
          ],
        }
      }
      if (text.includes('FROM material_shares')) {
        return { rows: [{ id: 7, share_token: token }] }
      }
      if (text.includes('FROM material_share_files')) {
        filesSql = text
        return {
          rows: [
            {
              id: 1,
              kind: 'pdf',
              original_name: 'a.pdf',
              conversion_status: 'none',
              page_count: 1,
              sort_order: 0,
              thumb_storage_key: 'k/thumb.jpg',
              thumb_updated_at: thumbUpdatedAt,
            },
          ],
        }
      }
      return { rows: [] }
    },
  }
  const resolved = await resolvePublicMaterialShare(pool, token, {})
  assert.equal(resolved.status, 'ok')
  assert.match(filesSql, /\bthumb_updated_at\b/)
  const req = {
    protocol: 'https',
    get(name) {
      if (name === 'host') return 'example.com'
      return undefined
    },
    headers: {},
  }
  const ogUrl = buildMaterialShareOgImageUrlForShare(req, resolved.material, resolved.files)
  const ms = new Date(thumbUpdatedAt).getTime()
  assert.match(ogUrl, new RegExp(`og\\.jpg\\?v=2-${ms}$`))
})

test('owner isolation returns null for wrong user', async () => {
  const pool = {
    query: async () => ({ rows: [] }),
  }
  const row = await loadOwnedMaterialRow(pool, 'owner-a', 99)
  assert.equal(row, null)
})

test('admin top users SQL uses username not email column', () => {
  assert.match(MATERIAL_SHARE_ADMIN_TOP_USERS_SQL, /\bu\.username\b/)
  assert.doesNotMatch(MATERIAL_SHARE_ADMIN_TOP_USERS_SQL, /\bu\.email\b/)
})

test('admin usage masks owner login id', async () => {
  const pool = {
    query: async (q) => {
      const text = String(q)
      if (text.includes('failed_conversions')) {
        return { rows: [{ materials: 1, files: 2, bytes: 3, failed_conversions: 0 }] }
      }
      return {
        rows: [{ id: 'u1', name: '홍길동', username: 'honguser', materials: 1, bytes: 100 }],
      }
    },
  }
  const usage = await getAdminMaterialShareUsage(pool)
  assert.equal(usage.topUsers[0].username, 'h****r')
  assert.equal(usage.topUsers[0].name, '홍*동')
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
    [
      {
        id: 9,
        sort_order: 0,
        kind: 'pdf',
        conversion_status: 'none',
        thumb_storage_key: 'k/thumb.jpg',
        thumb_status: 'done',
        thumb_updated_at: '2026-06-01T12:00:00.000Z',
      },
    ],
  )
  assert.match(String(item.coverThumbUrl), /^\/api\/material-shares\/42\/cover-thumb\.jpg\?v=/)
  assert.doesNotMatch(String(item.coverThumbUrl), /public/)
  assert.equal(item.effectiveThumb.status, 'ready')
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