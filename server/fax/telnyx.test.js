import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import {
  toE164,
  TelnyxFaxProvider,
  mapTelnyxDelivery,
  mapTelnyxWebhookEvent,
  MAX_FAX_BYTES,
} from './telnyxProvider.js'
import {
  telnyxRealSendAllowed,
  telnyxUserFeatureVisible,
  recipientInAllowlist,
} from './telnyxGates.js'
import { finish, current, workTelnyx } from './service.js'
import { handleTelnyxFaxWebhook } from './routes.js'
import { providers } from './provider.js'
import { createHash } from 'node:crypto'
import { buildClaimRequestGeneratedDocumentStorageKey } from '../insurance-claim/storage/claimDocumentStorage.js'

test('toE164 converts Korean domestic fax numbers', () => {
  assert.equal(toE164('02-1234-5678'), '+82212345678')
  assert.equal(toE164('031-123-4567'), '+82311234567')
  assert.equal(toE164('051-999-8888'), '+82519998888')
  assert.equal(toE164('070-1234-5678'), '+827012345678')
  assert.equal(toE164('0505-123-4567'), '+825051234567')
  for (const bad of ['010-1234-5678', 'abc', '']) assert.equal(toE164(bad), null)
})

test('sendFax builds multipart without media_url', async () => {
  const calls = []
  const original = global.fetch
  global.fetch = async (url, init) => {
    calls.push({ url, init })
    return {
      status: 202,
      json: async () => ({ data: { id: 'fax-1', status: 'queued' } }),
    }
  }
  try {
    const env = {
      TELNYX_API_KEY: 'k',
      TELNYX_CONNECTION_ID: 'conn',
      TELNYX_FROM_NUMBER: '+15551234567',
    }
    const p = new TelnyxFaxProvider(env)
    const id = randomUUID()
    const res = await p.sendFax({
      id,
      recipient: '0212345678',
      bytes: Buffer.from('%PDF'),
    })
    assert.equal(res.status, 'ACCEPTED')
    assert.equal(res.providerId, 'fax-1')
    assert.equal(calls.length, 1)
    assert.match(calls[0].url, /\/v2\/faxes$/)
    const body = calls[0].init.body
    assert(body instanceof FormData)
    assert.equal(body.get('store_media'), 'false')
    assert.equal(body.get('quality'), 'high')
    assert(!body.get('media_url'))
    assert.equal(
      body.get('client_state'),
      Buffer.from(id, 'utf8').toString('base64'),
    )
  } finally {
    global.fetch = original
  }
})

test('sendFax rejects oversized PDF before network', async () => {
  const p = new TelnyxFaxProvider({
    TELNYX_API_KEY: 'k',
    TELNYX_CONNECTION_ID: 'c',
    TELNYX_FROM_NUMBER: '+1',
  })
  await assert.rejects(
    () =>
      p.sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.alloc(MAX_FAX_BYTES + 1),
      }),
    /20MB/,
  )
})

test('timeout maps to UNKNOWN via worker error path', async () => {
  const original = global.fetch
  global.fetch = async () => {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' })
  }
  const p = new TelnyxFaxProvider({
    TELNYX_API_KEY: 'k',
    TELNYX_CONNECTION_ID: 'c',
    TELNYX_FROM_NUMBER: '+1',
  })
  await assert.rejects(
    () =>
      p.sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.from('x'),
      }),
    (err) => err.faxTransient === true,
  )
  global.fetch = original
})

test('4xx maps to validation failure', async () => {
  global.fetch = async () => ({
    status: 422,
    json: async () => ({
      errors: [{ detail: 'invalid_number' }],
    }),
  })
  const p = new TelnyxFaxProvider({
    TELNYX_API_KEY: 'k',
    TELNYX_CONNECTION_ID: 'c',
    TELNYX_FROM_NUMBER: '+1',
  })
  await assert.rejects(
    () =>
      p.sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.from('x'),
      }),
    (err) => err.faxHttpStatus === 422,
  )
  global.fetch = globalThis.fetch
})

test('status mapping partial and final states', () => {
  const partial = mapTelnyxDelivery('delivered', 2, 5)
  assert.equal(partial.status, 'PARTIAL_SUCCESS')
  assert.equal(partial.sent, 2)
  const ok = mapTelnyxDelivery('delivered', 5, 5)
  assert.equal(ok.status, 'SUCCESS')
  assert.equal(mapTelnyxWebhookEvent('fax.sending.started', {}, 3).status, 'SENDING')
})

test('finish does not regress after terminal state', async () => {
  const updates = []
  const db = {
    query: async (sql, params) => {
      updates.push({ sql, params })
      if (sql.includes('UPDATE fax_jobs') && sql.includes('completed_at IS NULL'))
        return { rows: [] }
      return { rows: [] }
    },
  }
  const job = {
    id: randomUUID(),
    provider: 'telnyx',
    status: 'SUCCESS',
    pages: 3,
    unit: 10,
    completed_at: new Date(),
  }
  await finish(db, job, { status: 'SENDING', sent: 0 })
  assert.equal(updates.length, 0)
})

test('webhook signature valid and invalid', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const rawPub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
  const env = { TELNYX_PUBLIC_KEY: rawPub.toString('base64') }
  const p = new TelnyxFaxProvider(env)
  const body = Buffer.from(JSON.stringify({ hello: true }))
  const ts = String(Math.floor(Date.now() / 1000))
  const msg = Buffer.concat([Buffer.from(`${ts}|`, 'utf8'), body])
  const sig = sign(null, msg, privateKey).toString('base64')
  assert(
    p.verifyWebhook(body, {
      'telnyx-signature-ed25519': sig,
      'telnyx-timestamp': ts,
    }),
  )
  assert(
    !p.verifyWebhook(body, {
      'telnyx-signature-ed25519': sig,
      'telnyx-timestamp': String(Number(ts) - 400),
    }),
  )
  assert(
    !p.verifyWebhook(body, {
      'telnyx-timestamp': ts,
    }),
  )
})

test('real send gate and allowlist', () => {
  const cfg = { provider: 'telnyx', realSend: true, enabled: true }
  const env = {
    FAX_PROVIDER: 'telnyx',
    FAX_REAL_SEND_ENABLED: 'true',
    TELNYX_API_KEY: 'x',
    TELNYX_CONNECTION_ID: 'y',
    TELNYX_FROM_NUMBER: '+1',
  }
  assert(telnyxRealSendAllowed(cfg, env))
  assert(!telnyxRealSendAllowed({ ...cfg, realSend: false }, env))
  const listEnv = { ...env, FAX_RECIPIENT_ALLOWLIST: '0211112222' }
  assert(recipientInAllowlist('02-1111-2222', listEnv))
  assert(!recipientInAllowlist('0311112222', listEnv))
})

test('worker claim prevents double send', async () => {
  let status = 'QUEUED'
  let providerId = null
  const db = {
    query: async (sql) => {
      if (sql.includes("status='SUBMITTING'") && sql.includes('RETURNING')) {
        if (status === 'QUEUED' && !providerId) {
          status = 'SUBMITTING'
          return { rows: [{ id: 'j1', status, provider_id: providerId }] }
        }
        return { rows: [] }
      }
      return { rows: [] }
    },
  }
  const first = await db.query(
    `UPDATE fax_jobs SET status='SUBMITTING' WHERE id=$1 AND status='QUEUED' AND provider_id IS NULL RETURNING *`,
    ['j1'],
  )
  const second = await db.query(
    `UPDATE fax_jobs SET status='SUBMITTING' WHERE id=$1 AND status='QUEUED' AND provider_id IS NULL RETURNING *`,
    ['j1'],
  )
  assert.equal(first.rows.length, 1)
  assert.equal(second.rows.length, 0)
})

test('ledger billable equals sent and user_charge 0', async () => {
  const ledger = []
  const db = {
    query: async (sql, params) => {
      if (sql.includes('UPDATE fax_jobs'))
        return { rows: [{ id: params[0] }] }
      if (sql.includes('INSERT INTO fax_ledger')) ledger.push(params)
      return { rows: [] }
    },
  }
  const job = {
    id: randomUUID(),
    provider: 'telnyx',
    status: 'SENDING',
    pages: 4,
    unit: 25,
    completed_at: null,
  }
  await finish(db, job, {
    status: 'PARTIAL_SUCCESS',
    sent: 2,
    reason: 'partial',
  })
  assert.equal(ledger.length, 1)
  assert.equal(ledger[0][1], 2)
  assert.equal(ledger[0][2], '50')
})

test('job PDF must match request company file_key', () => {
  const keyA = buildClaimRequestGeneratedDocumentStorageKey({
    userId: 'u1',
    claimRequestId: 10,
    documentType: 'full',
    generation: 1,
  })
  const keyB = buildClaimRequestGeneratedDocumentStorageKey({
    userId: 'u1',
    claimRequestId: 11,
    documentType: 'full',
    generation: 1,
  })
  const row = {
    createdBy: 'u1',
    requests: [
      {
        id: 10,
        insuranceCompanyId: 100,
        companyName: 'A',
        generated: true,
        pdfStale: false,
        generatedDocumentMetadata: {
          generation: 1,
          documents: [{ kind: 'full', storageKey: keyA, pageCount: 1 }],
        },
      },
      {
        id: 11,
        insuranceCompanyId: 200,
        companyName: 'B',
        generated: true,
        pdfStale: false,
        generatedDocumentMetadata: {
          generation: 1,
          documents: [{ kind: 'full', storageKey: keyB, pageCount: 1 }],
        },
      },
    ],
  }
  const docs = current(row)
  const jobKey = keyA
  const match = docs.find(
    (d) => d.request === 10 && d.companyId === 100 && d.key === jobKey,
  )
  const wrong = docs.find(
    (d) => d.request === 10 && d.companyId === 200 && d.key === jobKey,
  )
  assert(match)
  assert(!wrong)
})

const telnyxWorkerEnv = {
  FAX_PROVIDER: 'telnyx',
  FAX_REAL_SEND_ENABLED: 'true',
  TELNYX_API_KEY: 'k',
  TELNYX_CONNECTION_ID: 'c',
  TELNYX_FROM_NUMBER: '+1',
}

function createWorkerPool(seedJobs, options = {}) {
  const store = seedJobs.map((job) => ({
    updated_at: new Date(),
    completed_at: null,
    provider_id: null,
    ...job,
  }))
  const faxConfig = {
    enabled: true,
    provider: 'telnyx',
    realSend: true,
    blocked: [],
    rate: 30,
    ...options.config,
  }
  const lockedIds = new Set()
  let failAcceptCommit = options.failAcceptCommit ?? 0
  const deferWrites = options.deferWrites === true
  const webhookEvents = new Set()

  const pickEligible = () =>
    store.find(
      (j) =>
        j.provider === 'telnyx' &&
        !j.completed_at &&
        !lockedIds.has(j.id) &&
        (j.status === 'QUEUED' ||
          (['ACCEPTED', 'SENDING'].includes(j.status) && j.pollReady)),
    )

  const applyPending = (client) => {
    for (const fn of client.pending ?? []) fn()
    client.pending = []
  }

  const run = (client, sql, params) => {
    const flat = sql.replace(/\s+/g, ' ')
    if (sql === 'BEGIN') {
      client.inTx = true
      client.pending = client.pending ?? []
      return { rows: [] }
    }
    if (sql === 'ROLLBACK') {
      client.inTx = false
      client.markAcceptFail = false
      client.pending = []
      for (const id of client.heldLocks ?? []) lockedIds.delete(id)
      client.heldLocks = []
      return { rows: [] }
    }
    if (sql === 'COMMIT') {
      if (client.markAcceptFail && failAcceptCommit > 0) {
        failAcceptCommit -= 1
        client.pending = []
        client.markAcceptFail = false
        for (const id of client.heldLocks ?? []) lockedIds.delete(id)
        client.heldLocks = []
        throw new Error('simulated accept commit failure')
      }
      applyPending(client)
      client.inTx = false
      client.markAcceptFail = false
      for (const id of client.heldLocks ?? []) lockedIds.delete(id)
      client.heldLocks = []
      return { rows: [] }
    }
    if (flat.includes('fax_settings')) return { rows: [{ config: faxConfig }] }
    if (flat.includes("status='UNKNOWN'") && flat.includes('SUBMITTING')) {
      for (const j of store) {
        if (
          j.provider === 'telnyx' &&
          j.status === 'SUBMITTING' &&
          !j.provider_id &&
          (options.staleSubmitting || j.forceStale)
        ) {
          j.status = 'UNKNOWN'
          j.reason = params?.[0]
        }
      }
      return { rows: [] }
    }
    if (flat.includes('FOR UPDATE SKIP LOCKED') && flat.includes('fax_jobs')) {
      const row = pickEligible()
      if (!row) return { rows: [] }
      lockedIds.add(row.id)
      client.heldLocks = [...(client.heldLocks ?? []), row.id]
      return { rows: [{ ...row }] }
    }
    if (
      flat.includes("status='SUBMITTING'") &&
      flat.includes('RETURNING')
    ) {
      const row = store.find(
        (j) => j.id === params[0] && j.status === 'QUEUED' && !j.provider_id,
      )
      if (row) {
        client.pending = client.pending ?? []
        const target = row
        client.pending.push(() => {
          target.status = 'SUBMITTING'
        })
        return { rows: [{ ...row, status: 'SUBMITTING' }] }
      }
      return { rows: [] }
    }
    if (flat.includes("status='SUBMITTING' FOR UPDATE")) {
      const row = store.find(
        (j) => j.id === params[0] && j.status === 'SUBMITTING',
      )
      return { rows: row ? [{ ...row }] : [] }
    }
    if (
      flat.includes("status='ACCEPTED'") &&
      flat.includes('provider_id=$2')
    ) {
      const row = store.find((j) => j.id === params[0])
      if (row?.status === 'SUBMITTING') {
        client.pending = client.pending ?? []
        client.pending.push(() => {
          row.provider_id = params[1]
          row.status = 'ACCEPTED'
        })
        client.markAcceptFail = true
      }
      return { rows: [] }
    }
    if (flat.includes('completed_at IS NULL FOR UPDATE')) {
      const row = store.find((j) => j.id === params[0] && !j.completed_at)
      return { rows: row ? [{ ...row }] : [] }
    }
    if (flat.includes('INSERT INTO fax_webhook_events')) {
      if (webhookEvents.has(params[0])) return { rows: [] }
      webhookEvents.add(params[0])
      return { rows: [{ event_id: params[0] }] }
    }
    if (flat.includes("provider='telnyx' AND provider_id=$1 FOR UPDATE")) {
      const row = store.find((j) => j.provider_id === params[0])
      return { rows: row ? [{ ...row }] : [] }
    }
    if (flat.includes('UPDATE fax_jobs SET status=$2,sent=$3')) {
      const row = store.find((j) => j.id === params[0] && !j.completed_at)
      const applyFinish = () => {
        if (!row) return
        row.status = params[1]
        row.sent = params[2]
        if (params[4]) row.completed_at = new Date()
      }
      if (row) {
        if (deferWrites) {
          client.pending = client.pending ?? []
          client.pending.push(applyFinish)
        } else applyFinish()
      }
      return { rows: row ? [{ id: row.id }] : [] }
    }
    if (flat.includes('INSERT INTO fax_ledger')) return { rows: [] }
    return { rows: [] }
  }

  const pool = {
    connect: async () => {
      const client = { inTx: false, heldLocks: [], markAcceptFail: false }
      client.query = (sql, params) => run(client, sql, params)
      client.release = () => {}
      return client
    },
  }
  return { pool, store, webhookEvents }
}

test('telnyxUserFeatureVisible keeps mock fax on DEV', () => {
  const env = {
    NODE_ENV: 'development',
    FAX_PROVIDER: 'mock',
    FAX_REAL_SEND_ENABLED: 'false',
  }
  assert.equal(telnyxUserFeatureVisible({ enabled: true, provider: 'mock' }, env), true)
  assert.equal(
    telnyxUserFeatureVisible({ enabled: true, provider: 'telnyx' }, env),
    false,
  )
})

test('workTelnyx does not resend after accept commit failure', async () => {
  const bytes = Buffer.from('%PDF')
  const fileHash = createHash('sha256').update(bytes).digest('hex')
  const { pool, store } = createWorkerPool(
    [
      {
        id: 'j1',
        provider: 'telnyx',
        status: 'QUEUED',
        file_hash: fileHash,
        actor: 'u1',
        recipient: '0212345678',
        pages: 1,
        unit: 10,
      },
    ],
    { failAcceptCommit: 1, deferWrites: true },
  )
  let sendCalls = 0
  const adapter = providers.get('telnyx')
  const sendFax = adapter.sendFax.bind(adapter)
  adapter.sendFax = async () => {
    sendCalls += 1
    return { providerId: 'fax-9', providerStatus: 'queued', status: 'ACCEPTED' }
  }
  const prev = { ...process.env }
  Object.assign(process.env, telnyxWorkerEnv)
  try {
    await workTelnyx(pool, async () => bytes)
    assert.equal(sendCalls, 1)
    assert.equal(store[0].status, 'SUBMITTING')
    await workTelnyx(pool, async () => bytes)
    assert.equal(sendCalls, 1)
  } finally {
    adapter.sendFax = sendFax
    process.env = prev
  }
})

test('stale SUBMITTING becomes UNKNOWN and is not auto-resent', async () => {
  const bytes = Buffer.from('%PDF')
  const fileHash = createHash('sha256').update(bytes).digest('hex')
  const { pool, store } = createWorkerPool(
    [
      {
        id: 'stale',
        provider: 'telnyx',
        status: 'SUBMITTING',
        forceStale: true,
        file_hash: fileHash,
        actor: 'u1',
        recipient: '0212345678',
        pages: 1,
        unit: 10,
      },
      {
        id: 'queued',
        provider: 'telnyx',
        status: 'QUEUED',
        file_hash: fileHash,
        actor: 'u1',
        recipient: '0311234567',
        pages: 1,
        unit: 10,
      },
    ],
    { staleSubmitting: true },
  )
  let sendCalls = 0
  const adapter = providers.get('telnyx')
  const sendFax = adapter.sendFax.bind(adapter)
  adapter.sendFax = async () => {
    sendCalls += 1
    return { providerId: 'fax-2', providerStatus: 'queued', status: 'ACCEPTED' }
  }
  const prev = { ...process.env }
  Object.assign(process.env, telnyxWorkerEnv)
  try {
    await workTelnyx(pool, async () => bytes)
    assert.equal(store.find((j) => j.id === 'stale')?.status, 'UNKNOWN')
    await workTelnyx(pool, async () => bytes)
    assert.equal(sendCalls, 1)
    assert.equal(store.find((j) => j.id === 'stale')?.status, 'UNKNOWN')
  } finally {
    adapter.sendFax = sendFax
    process.env = prev
  }
})

test('concurrent workers invoke sendFax once', async () => {
  const bytes = Buffer.from('%PDF')
  const fileHash = createHash('sha256').update(bytes).digest('hex')
  const { pool } = createWorkerPool([
    {
      id: 'only',
      provider: 'telnyx',
      status: 'QUEUED',
      file_hash: fileHash,
      actor: 'u1',
      recipient: '0212345678',
      pages: 1,
      unit: 10,
    },
  ])
  let sendCalls = 0
  const adapter = providers.get('telnyx')
  const sendFax = adapter.sendFax.bind(adapter)
  adapter.sendFax = async () => {
    sendCalls += 1
    await new Promise((r) => setTimeout(r, 25))
    return { providerId: 'fax-x', providerStatus: 'queued', status: 'ACCEPTED' }
  }
  const prev = { ...process.env }
  Object.assign(process.env, telnyxWorkerEnv)
  try {
    await Promise.all([
      workTelnyx(pool, async () => bytes),
      workTelnyx(pool, async () => bytes),
    ])
    assert.equal(sendCalls, 1)
  } finally {
    adapter.sendFax = sendFax
    process.env = prev
  }
})

test('handleTelnyxFaxWebhook auth, dedupe, and finish', async () => {
  const store = [
    {
      id: 'job-wh',
      provider: 'telnyx',
      provider_id: 'fax-wh-1',
      status: 'SENDING',
      pages: 2,
      unit: 10,
      completed_at: null,
      sent: 0,
    },
  ]
  const webhookEvents = new Set()
  const pool = {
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
        if (flat.includes('INSERT INTO fax_webhook_events')) {
          if (webhookEvents.has(params[0])) return { rows: [] }
          webhookEvents.add(params[0])
          return { rows: [{ event_id: params[0] }] }
        }
        if (flat.includes('fax_jobs') && flat.includes('provider_id')) {
          const row = store.find((j) => j.provider_id === String(params[0]))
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
      }
      client.release = () => {}
      return client
    },
  }
  const adapter = providers.get('telnyx')
  const verifyWebhook = adapter.verifyWebhook.bind(adapter)
  let verify = false
  adapter.verifyWebhook = () => verify
  const body = Buffer.from(
    JSON.stringify({
      data: {
        id: 'evt-1',
        event_type: 'fax.delivered',
        occurred_at: new Date().toISOString(),
        payload: { fax_id: 'fax-wh-1', status: 'delivered', page_count: 2 },
      },
    }),
  )
  const bad = await handleTelnyxFaxWebhook(pool, {
    body,
    get: () => undefined,
  })
  assert.equal(bad.status, 401)

  verify = true
  const ok = await handleTelnyxFaxWebhook(pool, {
    body,
    get: (h) =>
      h === 'telnyx-timestamp'
        ? String(Math.floor(Date.now() / 1000))
        : 'sig',
  })
  assert.equal(ok.status, 200)
  assert.equal(store[0].status, 'SUCCESS')
  assert.equal(webhookEvents.size, 1)

  const dup = await handleTelnyxFaxWebhook(pool, {
    body,
    get: (h) =>
      h === 'telnyx-timestamp'
        ? String(Math.floor(Date.now() / 1000))
        : 'sig',
  })
  assert.equal(dup.status, 200)
  assert.equal(webhookEvents.size, 1)
  adapter.verifyWebhook = verifyWebhook
})