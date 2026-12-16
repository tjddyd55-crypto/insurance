import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  PopbillFaxProvider,
  mapPopbillFaxResult,
  parsePopbillKstDateTime,
  verifyPopbillWebhookAuth,
} from './popbillProvider.js'
import {
  popbillRealSendAllowed,
  popbillUserFeatureVisible,
  popbillIsTest,
} from './popbillGates.js'
import {
  realSendAllowedFor,
  REAL_FAX_PROVIDERS,
  isKnownFaxProvider,
} from './realProviderGates.js'
import { providers, recipientInAllowlist } from './provider.js'
import { handlePopbillFaxWebhook } from './routes.js'

const corp = '1234567890'

function popbillEnv(over = {}) {
  return {
    FAX_PROVIDER: 'popbill',
    FAX_REAL_SEND_ENABLED: 'true',
    POPBILL_LINK_ID: 'LINK',
    POPBILL_SECRET_KEY: 'SECRET',
    POPBILL_CORP_NUM: corp,
    POPBILL_WEBHOOK_API_KEY: 'wh-secret',
    ...over,
  }
}

function mockFaxService(handlers = {}) {
  return {
    sendFaxBinary(CorpNum, options, success, error) {
      if (handlers.sendFaxBinary) return handlers.sendFaxBinary(CorpNum, options, success, error)
      success('PB-RCPT-1')
    },
    getFaxResult(CorpNum, receipt, userId, success, error) {
      if (handlers.getFaxResult)
        return handlers.getFaxResult(CorpNum, receipt, userId, success, error)
      success([])
    },
    getFaxResultRN(CorpNum, requestNum, userId, success, error) {
      if (handlers.getFaxResultRN)
        return handlers.getFaxResultRN(CorpNum, requestNum, userId, success, error)
      success([])
    },
    getBalance(CorpNum, success, error) {
      if (handlers.getBalance) return handlers.getBalance(CorpNum, success, error)
      success('1000')
    },
  }
}

function createTxPool(handlers) {
  return {
    connect: async () => {
      const client = { pending: [] }
      client.query = async (sql, params) => {
        const flat = sql.replace(/\s+/g, ' ')
        if (sql === 'BEGIN') return { rows: [] }
        if (sql === 'COMMIT') {
          for (const fn of client.pending) fn()
          client.pending = []
          return { rows: [] }
        }
        if (sql === 'ROLLBACK') {
          client.pending = []
          return { rows: [] }
        }
        return handlers({ flat, sql, params, client }) ?? { rows: [] }
      }
      client.release = () => {}
      return client
    },
  }
}

test('gates default off and popbill IS_TEST default', () => {
  assert.equal(popbillRealSendAllowed({ provider: 'popbill', realSend: true }, {}), false)
  assert.equal(popbillIsTest({}), true)
  assert.equal(popbillIsTest({ POPBILL_IS_TEST: 'false' }), false)
  const cfg = { provider: 'popbill', realSend: true, enabled: true }
  assert(popbillRealSendAllowed(cfg, popbillEnv()))
  assert(
    popbillUserFeatureVisible(
      { provider: 'popbill', enabled: true },
      popbillEnv({ FAX_REAL_SEND_ENABLED: 'false' }),
    ),
  )
})

test('each real-send gate condition required', () => {
  const cfg = { provider: 'popbill', realSend: true, enabled: true }
  const env = popbillEnv()
  assert(popbillRealSendAllowed(cfg, env))
  assert(!popbillRealSendAllowed({ ...cfg, realSend: false }, env))
  assert(!popbillRealSendAllowed({ ...cfg, provider: 'telnyx' }, env))
  assert(!popbillRealSendAllowed(cfg, { ...env, FAX_PROVIDER: 'mock' }))
  assert(!popbillRealSendAllowed(cfg, { ...env, FAX_REAL_SEND_ENABLED: 'false' }))
  assert(!popbillRealSendAllowed(cfg, { ...env, POPBILL_LINK_ID: '' }))
  assert(!popbillRealSendAllowed(cfg, { ...env, POPBILL_CORP_NUM: '12' }))
})

test('sendFax uses RequestNum binary receiver and maps receipt', async () => {
  const calls = []
  const svc = mockFaxService({
    sendFaxBinary(CorpNum, options, success) {
      calls.push({ CorpNum, options })
      success('026091414242700001')
    },
  })
  const env = popbillEnv({ POPBILL_SENDER_NUMBER: '' })
  const p = new PopbillFaxProvider(env, { faxService: svc })
  const id = randomUUID()
  const res = await p.sendFax({
    id,
    recipient: '02-1234-5678',
    bytes: Buffer.from('%PDF'),
  })
  assert.equal(res.providerId, '026091414242700001')
  assert.equal(res.status, 'ACCEPTED')
  assert.equal(calls[0].CorpNum, corp)
  assert.equal(calls[0].options.RequestNum, id)
  assert.equal(calls[0].options.Receiver, '0212345678')
  assert.equal(calls[0].options.BinaryFiles[0].fileData.toString(), '%PDF')
})

test('sendFax rejects empty receipt as transient', async () => {
  const env = popbillEnv()
  await assert.rejects(
    () =>
      new PopbillFaxProvider(env, {
        faxService: mockFaxService({
          sendFaxBinary(_c, _o, success) {
            success('')
          },
        }),
      }).sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.from('x'),
      }),
    (err) => err.faxTransient === true,
  )
})

test('requeryFaxJob does not apply unrelated receipt row', async () => {
  const svc = mockFaxService({
    getFaxResult(_c, receipt, _u, success) {
      assert.equal(receipt, 'WANTED')
      success([
        {
          receiptNum: 'OTHER',
          state: 3,
          result: 100,
          successPageCnt: 1,
        },
      ])
    },
  })
  const p = new PopbillFaxProvider(popbillEnv(), { faxService: svc })
  await assert.rejects(
    () => p.requeryFaxJob({ provider_id: 'WANTED', pages: 2 }),
    (err) => err.faxWebhookRetry === true,
  )
})

test('parsePopbillKstDateTime', () => {
  const dt = parsePopbillKstDateTime('20260101120000')
  assert(dt instanceof Date)
  assert(!Number.isNaN(dt.getTime()))
  assert.equal(parsePopbillKstDateTime('bad'), null)
  assert.equal(parsePopbillKstDateTime(''), null)
})

test('sendFax SDK auth error vs transient', async () => {
  const reject = (code) =>
    mockFaxService({
      sendFaxBinary(_c, _o, _s, error) {
        error({ code, message: 'fail' })
      },
    })
  const env = popbillEnv()
  await assert.rejects(
    () =>
      new PopbillFaxProvider(env, { faxService: reject(-11000000) }).sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.from('x'),
      }),
    (err) => err.faxHttpStatus === 403,
  )
  await assert.rejects(
    () =>
      new PopbillFaxProvider(env, {
        faxService: mockFaxService({
          sendFaxBinary(_c, _o, _s, error) {
            error({ code: -99999999, message: 'timeout' })
          },
        }),
      }).sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.from('x'),
      }),
    (err) => err.faxTransient === true,
  )
})

test('status mapping states and results', () => {
  assert.equal(mapPopbillFaxResult({ state: 0 }, 3).status, 'ACCEPTED')
  assert.equal(mapPopbillFaxResult({ state: 1 }, 3).status, 'ACCEPTED')
  assert.equal(mapPopbillFaxResult({ state: 2 }, 3).status, 'SENDING')
  assert.equal(mapPopbillFaxResult({ state: 4 }, 3).status, 'CANCELED')
  const ok = mapPopbillFaxResult({ state: 3, result: 100, successPageCnt: 3 }, 3)
  assert.equal(ok.status, 'SUCCESS')
  assert.equal(ok.sent, 3)
  const okNoPages = mapPopbillFaxResult({ state: 3, result: 100 }, 3)
  assert.equal(okNoPages.status, 'SUCCESS')
  assert.equal(okNoPages.sent, 3)
  const okZeroPages = mapPopbillFaxResult(
    { state: 3, result: 100, successPageCnt: 0 },
    3,
  )
  assert.equal(okZeroPages.status, 'SUCCESS')
  assert.equal(okZeroPages.sent, 3)
  const partial100 = mapPopbillFaxResult(
    { state: 3, result: 100, successPageCnt: 1 },
    3,
  )
  assert.equal(partial100.status, 'PARTIAL_SUCCESS')
  assert.equal(partial100.sent, 1)
  const partial = mapPopbillFaxResult(
    { state: 3, result: 502, successPageCnt: 1 },
    3,
  )
  assert.equal(partial.status, 'PARTIAL_SUCCESS')
  assert.equal(partial.sent, 1)
  const busy = mapPopbillFaxResult({ state: 3, result: 503 }, 2)
  assert.equal(busy.status, 'FAILED')
  assert.match(busy.reason, /통화/)
  const noAnswer = mapPopbillFaxResult({ state: 3, result: 505 }, 2)
  assert.match(noAnswer.reason, /응답/)
  const notFax = mapPopbillFaxResult({ state: 3, result: 516 }, 2)
  assert.match(notFax.reason, /팩스 기기/)
  const unconfirmed = mapPopbillFaxResult(
    { state: 3, result: 506, successPageCnt: 2 },
    2,
  )
  assert.equal(unconfirmed.status, 'SUCCESS')
  assert.equal(unconfirmed.reason, '수신 확인 불가')
})

test('getFaxStatus links receipt from request number', async () => {
  const id = randomUUID()
  const svc = mockFaxService({
    getFaxResultRN(_c, requestNum, _u, success) {
      assert.equal(requestNum, id)
      success([
        {
          receiptNum: 'RCPT-LINK',
          requestNum: id,
          state: 2,
          successPageCnt: 0,
        },
      ])
    },
  })
  const p = new PopbillFaxProvider(popbillEnv(), { faxService: svc })
  const st = await p.getFaxStatus({ id, pages: 1 })
  assert.equal(st.status, 'SENDING')
  assert.equal(st.receiptNum, 'RCPT-LINK')
})

test('webhook auth and corpNum', async () => {
  const prev = { ...process.env }
  Object.assign(process.env, popbillEnv())
  const pool = createTxPool(() => ({ rows: [] }))
  const noAuth = await handlePopbillFaxWebhook(pool, {
    body: {},
    get: () => undefined,
  })
  assert.equal(noAuth.status, 401)
  const req = {
    body: Buffer.from(JSON.stringify({ corpNum: corp, eventType: 'MANUAL' })),
    get(name) {
      if (name.toLowerCase() === 'x-api-key') return 'wrong'
      return undefined
    },
  }
  assert.equal((await handlePopbillFaxWebhook(pool, req)).status, 401)
  Object.assign(process.env, prev)
})

test('webhook 200 OK valid flow with dedupe and re-query', async () => {
  const env = popbillEnv()
  const prev = { ...process.env }
  Object.assign(process.env, env)
  const events = new Set()
  let webhookOccurredAt = undefined
  const jobId = randomUUID()
  const store = [
    {
      id: jobId,
      provider: 'popbill',
      provider_id: null,
      pages: 1,
      status: 'ACCEPTED',
      unit: 1,
      completed_at: null,
      sent: 0,
    },
  ]
  const pool = createTxPool(({ flat, params, client }) => {
    if (
      flat.includes('FROM fax_webhook_events WHERE event_id') ||
      flat.includes('fax_webhook_events WHERE event_id')
    ) {
      return { rows: events.has(params[0]) ? [{ event_id: params[0] }] : [] }
    }
    if (flat.includes('INSERT INTO fax_webhook_events')) {
      client.pending.push(() => {
        events.add(params[0])
        webhookOccurredAt = params[3]
      })
      return { rows: [] }
    }
    if (flat.includes("provider='popbill' AND id=$1")) {
      const row = store.find((j) => j.id === params[0])
      return { rows: row ? [{ ...row }] : [] }
    }
    if (flat.includes('UPDATE fax_jobs SET provider_id')) {
      const row = store.find((j) => j.id === params[0])
      if (row) row.provider_id = params[1]
      return { rows: [] }
    }
    if (flat.includes('UPDATE fax_jobs SET status=$2,sent=$3')) {
      const row = store.find((j) => j.id === params[0])
      if (row) {
        client.pending.push(() => {
          row.status = params[1]
          row.sent = params[2]
          if (params[4]) row.completed_at = new Date()
        })
      }
      return { rows: row ? [{ id: row.id }] : [] }
    }
    if (flat.includes('INSERT INTO fax_ledger')) return { rows: [] }
    return { rows: [] }
  })
  const adapter = new PopbillFaxProvider(env, {
    faxService: mockFaxService({
      getFaxResult(_c, receipt, _u, success) {
        success([
          {
            receiptNum: receipt,
            state: 3,
            result: 100,
            successPageCnt: 1,
          },
        ])
      },
    }),
  })
  providers.set('popbill', adapter)
  const body = {
    corpNum: corp,
    receiptNum: 'RCPT-9',
    requestNum: jobId,
    eventType: 'RESULT',
    resultDT: '20260101120000',
  }
  const makeReq = () => ({
    body: Buffer.from(JSON.stringify(body)),
    get(name) {
      const n = name.toLowerCase()
      if (n === 'x-api-key') return env.POPBILL_WEBHOOK_API_KEY
      if (n === 'pb-webhook-mid') return 'evt-1'
      return undefined
    },
  })
  const first = await handlePopbillFaxWebhook(pool, makeReq())
  assert.deepEqual(first.body, { result: 'OK' })
  assert.equal(first.status, 200)
  assert.equal(store[0].status, 'SUCCESS')
  assert(webhookOccurredAt instanceof Date)
  assert(!Number.isNaN(webhookOccurredAt.getTime()))
  const dup = await handlePopbillFaxWebhook(pool, makeReq())
  assert.equal(dup.status, 200)
  assert.equal(events.size, 1)
  providers.set('popbill', new PopbillFaxProvider())
  Object.assign(process.env, prev)
})

test('webhook re-query failure rolls back dedupe and returns 500', async () => {
  const env = popbillEnv()
  const prev = { ...process.env }
  Object.assign(process.env, env)
  const events = new Set()
  const jobId = randomUUID()
  const store = [
    {
      id: jobId,
      provider: 'popbill',
      provider_id: 'RCPT-FAIL',
      pages: 1,
      status: 'ACCEPTED',
      unit: 1,
      completed_at: null,
      sent: 0,
    },
  ]
  let failOnce = true
  const pool = createTxPool(({ flat, params, client }) => {
    if (flat.includes('fax_webhook_events WHERE event_id')) {
      return { rows: events.has(params[0]) ? [{ event_id: params[0] }] : [] }
    }
    if (flat.includes('INSERT INTO fax_webhook_events')) {
      client.pending.push(() => events.add(params[0]))
      return { rows: [] }
    }
    if (flat.includes("provider='popbill' AND provider_id=$1")) {
      const row = store.find((j) => j.provider_id === params[0])
      return { rows: row ? [{ ...row }] : [] }
    }
    if (flat.includes('UPDATE fax_jobs SET status=$2,sent=$3')) {
      const row = store.find((j) => j.id === params[0])
      if (row) {
        client.pending.push(() => {
          row.status = params[1]
          row.sent = params[2]
          if (params[4]) row.completed_at = new Date()
        })
      }
      return { rows: row ? [{ id: row.id }] : [] }
    }
    if (flat.includes('INSERT INTO fax_ledger')) return { rows: [] }
    return { rows: [] }
  })
  const adapter = new PopbillFaxProvider(env, {
    faxService: mockFaxService({
      getFaxResult(_c, _r, _u, success, error) {
        if (failOnce) {
          failOnce = false
          error({ code: -99999999, message: 'timeout' })
          return
        }
        success([
          {
            receiptNum: 'RCPT-FAIL',
            state: 3,
            result: 100,
            successPageCnt: 1,
          },
        ])
      },
    }),
  })
  providers.set('popbill', adapter)
  const makeReq = () => ({
    body: Buffer.from(
      JSON.stringify({
        corpNum: corp,
        receiptNum: 'RCPT-FAIL',
        eventType: 'RESULT',
        resultDT: '20260101120000',
      }),
    ),
    get(name) {
      const n = name.toLowerCase()
      if (n === 'x-api-key') return env.POPBILL_WEBHOOK_API_KEY
      if (n === 'pb-webhook-mid') return 'evt-retry'
      return undefined
    },
  })
  const first = await handlePopbillFaxWebhook(pool, makeReq())
  assert.equal(first.status, 500)
  assert.equal(events.size, 0)
  assert.equal(store[0].status, 'ACCEPTED')
  const second = await handlePopbillFaxWebhook(pool, makeReq())
  assert.equal(second.status, 200)
  assert.equal(events.size, 1)
  assert.equal(store[0].status, 'SUCCESS')
  providers.set('popbill', new PopbillFaxProvider())
  Object.assign(process.env, prev)
})

test('webhook basic auth and MANUAL ack', async () => {
  const env = popbillEnv({
    POPBILL_WEBHOOK_API_KEY: '',
    POPBILL_WEBHOOK_BASIC_USER: 'user',
    POPBILL_WEBHOOK_BASIC_PASSWORD: 'pass',
  })
  const prev = { ...process.env }
  Object.assign(process.env, env)
  const pool = createTxPool(() => ({ rows: [] }))
  const token = Buffer.from('user:pass', 'utf8').toString('base64')
  const manual = await handlePopbillFaxWebhook(pool, {
    body: Buffer.from(JSON.stringify({ corpNum: corp, eventType: 'MANUAL' })),
    get(name) {
      if (name.toLowerCase() === 'authorization') return `Basic ${token}`
      return undefined
    },
  })
  assert.equal(manual.status, 200)
  Object.assign(process.env, prev)
})

test('allowlist enforcement with popbill real-send config', () => {
  const config = { provider: 'popbill', realSend: true, enabled: true }
  const env = popbillEnv({ FAX_RECIPIENT_ALLOWLIST: '0211112222' })
  const prevList = process.env.FAX_RECIPIENT_ALLOWLIST
  Object.assign(process.env, env)
  assert(realSendAllowedFor(config, process.env))
  assert(REAL_FAX_PROVIDERS.includes('popbill'))
  assert(recipientInAllowlist('0211112222', process.env))
  assert(!recipientInAllowlist('0311112222', process.env))
  process.env.FAX_RECIPIENT_ALLOWLIST = prevList
})

test('admin provider list includes popbill and realSend flag', () => {
  assert(providers.has('popbill'))
  assert(REAL_FAX_PROVIDERS.includes('popbill'))
  assert(isKnownFaxProvider('lguplus'))
  assert.equal(
    REAL_FAX_PROVIDERS.includes('popbill') ? true : false,
    true,
  )
  assert.equal(REAL_FAX_PROVIDERS.includes('lguplus'), false)
})

test('verifyPopbillWebhookAuth api key timing safe', () => {
  const env = popbillEnv()
  assert(
    verifyPopbillWebhookAuth(
      { get: (n) => (n === 'x-api-key' ? 'wh-secret' : undefined) },
      env,
    ),
  )
  assert(
    !verifyPopbillWebhookAuth(
      { get: (n) => (n === 'x-api-key' ? 'wh-secre' : undefined) },
      env,
    ),
  )
})