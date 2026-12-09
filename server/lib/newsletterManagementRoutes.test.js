import test from 'node:test'
import assert from 'node:assert/strict'
import { registerInsurerNewsApi } from '../registerInsurerNewsApi.js'
import { registerPublicBoardWriterApi } from '../registerPublicBoardWriterApi.js'

const result = rows => ({ rows, rowCount: rows.length })

function collectRoutes(register, pool) {
  const routes = new Map()
  const router = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map(method => [
    method, (path, ...handlers) => routes.set(`${method} ${path}`, handlers.at(-1)),
  ]))
  register(router, { pool, requireAuth() {}, handleDbError(error) { throw error }, effectiveTenantGaId: () => 7 })
  return routes
}

async function request(handler, req) {
  const reply = { code: 200, status(code) { this.code = code; return this }, json(data) { this.data = data } }
  await handler(req, reply)
  return reply
}

test('insurer facets apply feed visibility and collection owner without the list limit or selected insurer', async () => {
  const calls = []
  const routes = collectRoutes(registerInsurerNewsApi, { query(sql, args) {
    calls.push([sql, args])
    if (sql.includes('SELECT id, name, company_code')) {
      return result([{ id: 1, name: '생명', company_code: 'LIFE' }, { id: 2, name: '손해', company_code: 'NON_LIFE' }])
    }
    if (sql.includes('GROUP BY 1, 2, 3')) return result([{ company_id: 1, pub_cnt: '12' }])
    return result([])
  } })
  const response = await request(routes.get('get /insurer-news/feed'), {
    user: { id: 'account', role: 'USER' },
    query: { limit: '1', insurerSlug: 'non-life', collection: 'folder', folderId: '8' },
  })
  assert.equal(response.code, 200)
  assert.deepEqual(response.data.insurers.map(item => item.newsletterCount), [12, 0])
  const [aggregate, args] = calls.find(([sql]) => sql.includes('GROUP BY 1, 2, 3'))
  assert.match(aggregate, /n\.deleted_at IS NULL/)
  assert.match(aggregate, /n\.status = 'PUBLISHED'/)
  assert.match(aggregate, /customerVisible/)
  assert.match(aggregate, /f\.user_id = \$3 AND f\.id = \$4/)
  assert.doesNotMatch(aggregate, /LIMIT|LOWER\(TRIM\(n\.payload->>'insurerSlug'\)\)/)
  assert.deepEqual(args, [7, 'INSURER', 'account', '8'])
})

test('ordinary users and admins from a different GA cannot create or manage board posts', async () => {
  const routes = collectRoutes(registerPublicBoardWriterApi, { query(sql) {
    assert.match(sql, /newsletter_boards/)
    return result([{ id: 'private', board_scope: 'ga', owner_ga_id: 8, is_active: true }])
  } })
  const path = '/insurer-news/manage-boards/:boardId'
  const params = { boardId: 'private', newsletterId: 'post' }
  for (const key of [`post ${path}/newsletters`, `patch ${path}/newsletters/:newsletterId`,
    `delete ${path}/newsletters/:newsletterId`, `post ${path}/attachments/presign`]) {
    const handler = routes.get(key)
    const denied = await request(handler, { params, user: { id: 'user', role: 'USER', gaId: 8 } })
    assert.equal(denied.code, 403)
    const outside = await request(handler, { params, user: { id: 'admin', role: 'GA_ADMIN', gaId: 7 } })
    assert.equal(outside.code, 404)
  }
})

test('administrator creation uses authenticated author snapshot and existing attachment transaction', async () => {
  const board = { id: 'board', slug: 'local', label: '지점 소식지', board_scope: 'ga', owner_ga_id: 7, ga_name: '서울중앙', ga_code: 'SEOUL', is_active: true }
  let row
  const pool = { query(sql) {
    if (sql.includes('FROM newsletter_boards')) return result([board])
    if (sql.includes('FROM ga_companies')) return result([{ code: 'SEOUL' }])
    if (sql.includes('FROM insurance_company_newsletters n')) return result([row])
    if (sql.includes('insurance_company_newsletter_attachments')) return result([])
    throw new Error(sql)
  } }
  const routes = collectRoutes((router, ctx) => registerPublicBoardWriterApi(router, {
    ...ctx,
    withTransaction: callback => callback({
      query(sql, params) {
        assert.match(sql, /INSERT INTO insurance_company_newsletters/)
        row = { id: params[0], ga_id: params[1], company_name_snapshot: params[2], status: params[3], body_text: params[4], payload: JSON.parse(params[5]), updated_at: new Date() }
        return result([row])
      },
    }),
  }), pool)
  const response = await request(routes.get('post /insurer-news/manage-boards/:boardId/newsletters'), {
    user: { id: 'authenticated-admin', role: 'GA_ADMIN', gaId: 7 },
    params: { boardId: board.id },
    body: { bodyText: '테스트', authorDisplayName: '위조한 작성자', publisherId: 'untrusted' },
  })
  assert.equal(response.code, 201)
  assert.equal(row.payload.publisherId, 'authenticated-admin')
  assert.equal(response.data.authorDisplayName, '서울중앙 · 관리자')
})
