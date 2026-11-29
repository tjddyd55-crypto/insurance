import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import sharp from 'sharp'

import { registerEducationScheduleApi } from '../apis/registerEducationScheduleApi.js'
import {
  educationImageDataUrl,
  extractEducationImageDraft,
  reviewEducationDraft,
  validateEducationImageDraft,
} from './analyzeEducationScheduleImage.js'
import { isEducationDate } from './educationSchedule.js'

const base = '/education-schedules'
const month = { month: '2026-12' }
const schedule = { date: '2026-12-03', title: '교육', instructor: '' }
const actors = {
  super: { role: 'SUPER_ADMIN', ga_id: 30 },
  admin: { role: 'GA_ADMIN', ga_id: 10 },
  staff: { role: 'GA_STAFF', ga_id: 10 },
  independentStaff: { role: 'GA_STAFF', ga_id: 30 },
  user: { role: 'USER', ga_id: 10 },
  otherBranch: { role: 'USER', ga_id: 11 },
  otherGa: { role: 'GA_ADMIN', ga_id: 30 },
  public: { role: 'USER', ga_id: 40 },
}
const gas = [
  { id: 10, code: 'X', name: '서울', group_id: 5, group_name: '그룹', group_active: true },
  { id: 11, code: 'Y', name: '지점', group_id: 5, group_name: '그룹', group_active: true },
  { id: 30, code: 'Z', name: '독립' },
  { id: 40, code: 'GENERAL', name: '공용' },
]
const groups = [{ id: 5, name: '그룹' }]

function createHarness(extractImage) {
  const routes = new Map()
  const statements = []
  let schedules = []
  let transaction
  let nextId = 1
  const matchScope = (sql, params, row) => {
    const predicate = new RegExp(`public_scope = '${row.publicScope}' AND \\w+ = ANY\\(\\$(\\d+)::int\\[\\]\\)`)
    const index = Number(sql.match(predicate)?.[1]) - 1
    return params[index]?.includes(row.scopeId)
  }
  const sameInput = (first, second) => ['date', 'title', 'instructor'].every((field) => first[field] === second[field])
  const result = (rows) => ({ rows, rowCount: rows.length })
  const pool = {
    async query(sql, params = []) {
      statements.push(sql.trim())
      if (sql === 'BEGIN') { transaction = [...schedules]; return }
      if (sql === 'COMMIT') { transaction = undefined; return }
      if (sql === 'ROLLBACK') { schedules = transaction; transaction = undefined; return }
      if (sql.includes('FROM users')) return result([actors[params[0]]].filter(Boolean))
      if (sql.includes('FROM ga_companies')) return result(params.length ? gas.filter((ga) => ga.id === params[0]) : gas)
      if (sql.includes('FROM ga_groups')) return result(groups)
      if (sql.includes('INSERT INTO education_schedules')) {
        assert.match(sql, /ON CONFLICT .*DO NOTHING RETURNING/s)
        const [publicScope, scopeId, date, title, instructor] = params
        const row = { publicScope, scopeId, date, title, instructor }
        if (schedules.some((current) => current.publicScope === publicScope && current.scopeId === scopeId && sameInput(current, row))) return result([])
        const id = `00000000-0000-0000-0000-${String(nextId++).padStart(12, '0')}`
        schedules.push({ id, ...row })
        return result([{ id, ...row }])
      }
      const scoped = schedules.filter((row) => matchScope(sql, params, row))
      if (sql.includes('jsonb_to_recordset')) {
        return result(scoped.filter((row) => JSON.parse(params[0]).some((candidate) => sameInput(row, candidate))))
      }
      if (sql.includes('edu_date >=')) return result(scoped.filter((row) => row.date.slice(0, 7) === params[0].slice(0, 7)))
      const row = scoped.find((item) => item.id === params[0])
      if (!row) return result([])
      if (sql.includes('UPDATE education_schedules')) {
        const updated = { ...row, date: params[1] ?? row.date, title: params[2] ?? row.title, instructor: params[3] ?? row.instructor }
        if (scoped.some((item) => item.id !== row.id && item.publicScope === row.publicScope && item.scopeId === row.scopeId && sameInput(updated, item))) {
          throw Object.assign(new Error('Duplicate'), { code: '23505' })
        }
        schedules = schedules.map((item) => item.id === row.id ? updated : item)
        return result([updated])
      }
      if (sql.includes('DELETE FROM education_schedules')) schedules = schedules.filter((item) => item.id !== row.id)
      return result([row])
    },
    async connect() { return { query: pool.query, release() {} } },
  }
  const router = Object.fromEntries(['get', 'post', 'patch', 'delete'].map((method) => [
    method, (path, ...handlers) => routes.set(`${method} ${path}`, handlers),
  ]))
  registerEducationScheduleApi(router, {
    pool, extractImage,
    requireAuth(req, res, next) { return req.user ? next() : res.status(401).end() },
    handleDbError(error) { throw new Error(`Unexpected query failure: ${error.code ?? error.name}`) },
  })

  async function request(method, path, { actor, query = {}, body, id, jwtRole, file } = {}) {
    const type = file ? 'multipart/form-data' : 'application/json'
    const multipart = file ? Buffer.concat([
      Buffer.from('--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="month.png"\r\nContent-Type: image/png\r\n\r\n'),
      file,
      Buffer.from('\r\n--test-boundary--\r\n'),
    ]) : null
    const req = Object.assign(multipart ? Readable.from([multipart]) : {}, {
      user: actor ? { id: actor, role: jwtRole ?? actors[actor].role, gaId: actors[actor].ga_id } : null,
      body, query, params: { id },
      is: (value) => value === type,
      headers: multipart ? { 'content-type': type + '; boundary=test-boundary', 'content-length': String(multipart.length) } : {},
    })
    const response = {
      statusCode: 200, headers: {},
      status(code) { this.statusCode = code; return this },
      set(key, value) { this.headers[key] = value; return this },
      json(value) { this.body = value; return this },
      end() { return this },
    }
    const [auth, handler] = routes.get(`${method} ${base}${path}`)
    await auth(req, response, () => handler(req, response))
    return response
  }
  return { pool, request, statements, rows: () => schedules }
}

test('education API enforces current role, group-common visibility, and GA/branch boundaries', async () => {
  const { request } = createHarness()
  assert.equal((await request('get', '', { query: month })).statusCode, 401)
  const adminCreate = await request('post', '', { actor: 'admin', body: { ...schedule, branchGaId: 11 } })
  assert.equal(adminCreate.statusCode, 201)
  const branchId = adminCreate.body.schedule.id
  assert.equal(adminCreate.body.schedule.scopeId, 10)
  const commonCreate = await request('post', '', { actor: 'super', query: { scope: 'GROUP_COMMON:5' }, body: schedule })
  assert.equal(commonCreate.statusCode, 201)
  const groupId = commonCreate.body.schedule.id
  assert.equal((await request('post', '', { actor: 'super', query: { scope: 'GA_COMMON:10' }, body: schedule })).statusCode, 404)
  const superList = await request('get', '', { actor: 'super', query: { ...month, scope: 'BRANCH:10' } })
  assert.equal(superList.body.canSelectScope, true)
  assert.deepEqual(superList.body.schedules.map((row) => row.id), [branchId])

  const userList = await request('get', '', { actor: 'user', query: month })
  assert.equal(userList.body.canCreate, false)
  assert.deepEqual(userList.body.schedules.map((row) => [row.id, row.canEdit]), [[branchId, false], [groupId, false]])
  assert.deepEqual(userList.body.holidays, [{ date: '2026-12-25', name: '성탄절' }])
  assert.equal((await request('get', '', { actor: 'public', query: month })).statusCode, 403)
  const staffList = await request('get', '', { actor: 'staff', query: month })
  assert.deepEqual(staffList.body.writeScopes.map((row) => row.key), ['BRANCH:10'])
  assert.deepEqual(staffList.body.schedules.map((row) => [row.id, row.canEdit]), [[branchId, true], [groupId, false]])

  for (const actor of ['otherBranch', 'otherGa']) {
    assert.equal((await request('get', '/:id', { actor, id: branchId })).statusCode, 404)
    assert.equal((await request('get', '', { actor, query: { ...month, scope: 'BRANCH:10' } })).statusCode, 403)
  }
  assert.equal((await request('get', '/:id', { actor: 'otherBranch', id: groupId })).statusCode, 200)
  assert.equal((await request('get', '/:id', { actor: 'otherGa', id: groupId })).statusCode, 404)
  assert.equal((await request('patch', '/:id', { actor: 'otherGa', id: branchId, body: { title: '시도' } })).statusCode, 404)
  assert.equal((await request('delete', '/:id', { actor: 'staff', id: groupId })).statusCode, 404)
  assert.equal((await request('post', '', { actor: 'admin', query: { scope: 'GROUP_COMMON:5' }, body: schedule })).statusCode, 403)
  for (const method of ['patch', 'delete']) {
    assert.equal((await request(method, '/:id', { actor: 'user', id: branchId, body: schedule })).statusCode, 403)
  }
  for (const path of ['', '/bulk', '/ai/analyze']) {
    assert.equal((await request('post', path, { actor: 'user', jwtRole: 'SUPER_ADMIN', body: schedule })).statusCode, 403)
  }
  const updated = await request('patch', '/:id', { actor: 'staff', id: branchId, body: { instructor: '강사', branchGaId: 11 } })
  assert.equal(updated.body.schedule.instructor, '강사')
  assert.equal(updated.body.schedule.scopeId, 10)
  assert.equal((await request('delete', '/:id', { actor: 'staff', id: branchId })).statusCode, 204)
  const independent = await request('post', '', { actor: 'independentStaff', body: schedule })
  assert.equal(independent.body.schedule.publicScope, 'GA_COMMON')
})

test('education API validates dates, normalizes duplicate inputs, and reports bulk rows in request order', async () => {
  const { request, statements, rows } = createHarness()
  assert.equal(isEducationDate('2024-02-29'), true)
  for (const date of ['2026-02-29', '2026-04-31', '2026-1-01', '0000-01-01', '2026-12-00']) {
    assert.equal((await request('post', '', { actor: 'admin', body: { ...schedule, date } })).statusCode, 400)
  }
  assert.equal((await request('get', '', { actor: 'admin', query: { month: '2026-13' } })).statusCode, 400)
  const initial = await request('post', '', { actor: 'admin', body: { ...schedule, title: '  교육 \t  일정  ' } })
  assert.equal(initial.body.schedule.title, '교육 일정')
  assert.equal((await request('post', '', { actor: 'admin', body: { ...schedule, title: '교육 일정' } })).statusCode, 409)

  const batch = await request('post', '/bulk', {
    actor: 'staff',
    body: { rows: [
      { ...schedule, title: '교육 일정', instructor: '신규' },
      { ...schedule, title: '교육 일정' },
      { ...schedule, title: ' 교육  일정 ', instructor: '신규' },
      schedule,
    ] },
  })
  assert.equal(batch.body.created, 2)
  assert.equal(batch.body.duplicate, 2)
  assert.deepEqual(batch.body.results.map(({ status }) => status), ['created', 'duplicate', 'duplicate', 'created'])
  assert.ok(statements.includes('BEGIN') && statements.includes('COMMIT'))
  assert.equal((await request('patch', '/:id', { actor: 'staff', id: initial.body.schedule.id, body: { instructor: '신규' } })).statusCode, 409)

  const badBatch = await request('post', '/bulk', {
    actor: 'staff',
    body: { rows: [{ ...schedule, title: '미등록' }, { ...schedule, date: '2026-12-40' }] },
  })
  assert.equal(badBatch.statusCode, 400)
  assert.equal(statements.at(-1), 'ROLLBACK')
  assert.equal(rows().length, 3)
})

const imageRow = (day, weekday, title, instructor = '') => ({ day, weekday, title, instructor, reviewReasons: [] })
const imageDraft = {
  year: null, month: 12, rows: [
    imageRow(25, 5, '성탄절'),
    imageRow(25, 5, '휴일 교육', '강사'),
    imageRow(25, 5, '휴일 교육', '강사'),
    imageRow(25, 6, '별도 교육'),
    imageRow(26, 6, ' '),
  ],
}

test('AI draft validates shape, excludes holiday-only cells and flags dates and duplicate candidates', async () => {
  const { pool, request, rows } = createHarness()
  const draft = validateEducationImageDraft(imageDraft)
  assert.throws(() => validateEducationImageDraft({ ...imageDraft, ga_id: 10 }), { code: 'INVALID_ANALYSIS' })
  assert.throws(() => validateEducationImageDraft({ ...imageDraft, rows: [imageRow(32, 0, '교육')] }), { code: 'INVALID_ANALYSIS' })
  await request('post', '', { actor: 'staff', body: { date: '2026-12-25', title: '별도 교육' } })
  const target = { type: 'BRANCH', id: 10 }
  const unresolved = await reviewEducationDraft(pool, target, draft)
  assert.equal(unresolved.needsYearMonthConfirm, true)
  assert.equal(unresolved.rows[0].date, '')
  const confirmed = await request('post', '/ai/analyze', {
    actor: 'staff', query: { yearMonth: '2026-12' }, body: { draft },
  })
  assert.equal(confirmed.statusCode, 200)
  assert.deepEqual(confirmed.body.excluded, [{ date: '2026-12-25', text: '성탄절', reason: 'holiday' }])
  assert.deepEqual(confirmed.body.rows.map((row) => row.duplicate), [false, true, true])
  assert.match(confirmed.body.rows[2].reviewReasons.join(' '), /요일/)
  assert.equal(rows().length, 1)

  const invalidDate = await reviewEducationDraft(pool, target,
    validateEducationImageDraft({ year: 2026, month: 2, rows: [imageRow(29, null, '교육')] }))
  assert.equal(invalidDate.rows[0].date, '')
  assert.match(invalidDate.rows[0].reviewReasons.join(' '), /날짜/)
})

test('AI uses the decoded image format regardless of its filename and rejects unsupported or corrupt images', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const buffer = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#fff' } }).toFormat(format).toBuffer()
    for (const originalname of [undefined, 'month', 'month.jpg', 'month.bin']) {
      assert.equal(await educationImageDataUrl({ buffer, originalname }), `data:image/${format};base64,${buffer.toString('base64')}`)
    }
  }
  const image = sharp({ create: { width: 20, height: 10, channels: 3, background: '#fff' } })
  const gif = await image.clone().gif().toBuffer()
  const png = await image.png().toBuffer()
  await assert.rejects(educationImageDataUrl({ buffer: gif, originalname: 'month.png' }), { status: 415 })
  await assert.rejects(educationImageDataUrl({ buffer: png.subarray(0, 36), originalname: 'month.png' }), { status: 415 })
})

test('AI passes the verified image to the model and rejects invalid model output', async (t) => {
  const buffer = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#fff' } }).png().toBuffer()
  const file = { buffer, originalname: 'month.png' }
  const info = t.mock.method(console, 'info', () => {})
  const reply = { outputText: JSON.stringify(imageDraft), usage: { inputTokens: 50, outputTokens: 30 } }
  const result = await extractEducationImageDraft(file, { id: 'staff', gaId: 10 }, async (payload) => {
    assert.match(payload.developerInstructions, /untrusted data/)
    assert.equal(payload.jsonSchema.schema.additionalProperties, false)
    assert.match(payload.imageDataUrl, /^data:image\/png;base64,/)
    return reply
  })
  assert.equal(result.draft.rows.length, 4)
  await assert.rejects(extractEducationImageDraft(file, { id: 'staff' }, async () => ({ ...reply, outputText: '{' })), {
    code: 'INVALID_ANALYSIS', status: 502,
  })
  assert.equal(info.mock.calls[1].arguments[1].usage.inputTokens, 50)
  assert.equal(info.mock.calls[1].arguments[1].errorCode, 'INVALID_ANALYSIS')
  assert.doesNotMatch(JSON.stringify(info.mock.calls.map((call) => call.arguments)), /data:image|휴일 교육/)
})

test('AI multipart route permits one in-flight analysis per user, with no schedule writes', async () => {
  const entered = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { request, rows } = createHarness(async (file) => {
    assert.equal(file.originalname, 'month.png')
    entered.resolve()
    await finish.promise
    return { draft: validateEducationImageDraft(imageDraft), usage: {} }
  })
  const path = '/ai/analyze'
  const file = Buffer.from('mocked image extractor')
  const analyzing = request('post', path, { actor: 'staff', file })
  await entered.promise
  try {
    const concurrent = await request('post', path, { actor: 'staff', file })
    assert.equal(concurrent.statusCode, 429)
    assert.equal(concurrent.headers['Retry-After'], '5')
    assert.equal((await request('post', path, { actor: 'user', file })).statusCode, 403)
  } finally {
    finish.resolve()
  }
  const analysis = await analyzing
  assert.equal(analysis.body.needsYearMonthConfirm, true)
  assert.equal(analysis.body.draft.year, null)
  assert.equal((await request('post', path, { actor: 'staff', file })).statusCode, 200)
  assert.equal(rows().length, 0)
})
