import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

process.env.MATERIAL_SHARE_TEST_LOCAL_STORAGE = '1'

const { addMaterialShareFiles } = await import('./materialShareService.js')
const { normalizeMaterialShareOriginalName } = await import('./materialShareFilename.js')

function makePool({ onInsert } = {}) {
  const insertCapture = { params: null, storageKey: null }
  const materialRow = {
    id: 7,
    owner_user_id: 'owner-1',
    deleted_at: null,
    share_token: 'tok',
    title: 't',
    description: '',
    allow_download: true,
    is_active: true,
    view_count: 0,
    total_bytes: 0,
    cover_file_id: null,
    created_at: new Date(),
    updated_at: new Date(),
  }

  const settingsRow = {
    enabled: true,
    per_user_quota_bytes: 524288000,
    max_file_bytes: 31457280,
    max_files_per_material: 20,
    max_materials_per_user: 100,
    allowed_types: ['image', 'pdf', 'office', 'html'],
  }

  const client = {
    async query(sql, params) {
      const text = String(sql)
      if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') {
        return { rows: [] }
      }
      if (text.includes('INSERT INTO material_share_files')) {
        insertCapture.params = params
        onInsert?.(params)
        return {
          rows: [
            {
              id: 501,
              material_id: params[0],
              owner_user_id: params[1],
              kind: params[2],
              original_name: params[3],
              mime_type: params[4],
              ext: params[5],
              size_bytes: params[6],
              storage_key: params[7],
              sort_order: params[8],
              conversion_status: params[9],
              thumb_storage_key: null,
              thumb_status: 'pending',
              page_count: null,
            },
          ],
        }
      }
      if (text.includes('UPDATE material_share_files SET')) {
        insertCapture.storageKey = params[1]
        return {
          rows: [
            {
              id: 501,
              material_id: 7,
              owner_user_id: 'owner-1',
              kind: insertCapture.params ? insertCapture.params[2] : 'html',
              original_name: insertCapture.params ? insertCapture.params[3] : 'x.html',
              mime_type: insertCapture.params ? insertCapture.params[4] : 'text/html',
              ext: insertCapture.params ? insertCapture.params[5] : 'html',
              size_bytes: insertCapture.params ? insertCapture.params[6] : 0,
              storage_key: params[1],
              sort_order: insertCapture.params ? insertCapture.params[8] : 0,
              conversion_status: insertCapture.params ? insertCapture.params[9] : 'none',
              thumb_storage_key: null,
              thumb_status: 'pending',
              page_count: null,
            },
          ],
        }
      }
      if (text.includes('UPDATE material_shares SET total_bytes')) {
        return { rows: [] }
      }
      throw new Error(`unexpected client query: ${text}`)
    },
  }

  return {
    async query(sql) {
      const text = String(sql)
      if (text.includes('material_share_settings')) {
        return { rows: [settingsRow] }
      }
      if (text.includes('FROM material_shares') && text.includes('owner_user_id')) {
        return { rows: [materialRow] }
      }
      if (text.includes('COUNT(*)::INT AS c FROM material_share_files')) {
        return { rows: [{ c: 0 }] }
      }
      if (text.includes('used_bytes')) {
        return { rows: [{ material_count: 1, used_bytes: 0 }] }
      }
      throw new Error(`unexpected pool query: ${text}`)
    },
    async connect() {
      return {
        query: client.query.bind(client),
        release() {},
      }
    },
  }
}

test('addMaterialShareFiles inserts NFC Korean original_name and uploads to R2', async () => {
  const rawName = '보험\u1100안내.html'
  const expectedName = normalizeMaterialShareOriginalName(rawName)
  assert.equal(expectedName, expectedName.normalize('NFC'))

  const dir = await mkdtemp(join(tmpdir(), 'ms-add-files-'))
  const diskPath = join(dir, 'upload.bin')
  const htmlBody = '<!DOCTYPE html><html><body>안내</body></html>'
  await writeFile(diskPath, htmlBody, 'utf8')

  let insertParams = null
  let capturedStorageKey = null
  const pool = makePool({
    onInsert: (params) => {
      insertParams = params
    },
  })
  const origConnect = pool.connect.bind(pool)
  pool.connect = async () => {
    const client = await origConnect()
    const origQuery = client.query.bind(client)
    client.query = async (sql, params) => {
      const text = String(sql)
      if (text.includes('UPDATE material_share_files SET') && params?.[1]) {
        capturedStorageKey = params[1]
      }
      return origQuery(sql, params)
    }
    return client
  }

  const created = await addMaterialShareFiles(pool, 'owner-1', 7, [
    { path: diskPath, originalname: rawName, size: Buffer.byteLength(htmlBody, 'utf8') },
  ])

  assert.ok(insertParams, 'INSERT should run')
  assert.equal(insertParams[3], expectedName)
  assert.equal(created[0]?.originalName, expectedName)
  assert.ok(capturedStorageKey)
  const localPath = join(process.cwd(), 'server-data', 'consent-storage', capturedStorageKey)
  const storedBuf = await readFile(localPath)
  assert.equal(storedBuf.toString('utf8'), htmlBody)
})