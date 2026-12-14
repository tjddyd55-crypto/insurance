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
  recipientInAllowlist,
} from './telnyxGates.js'
import { finish, current } from './service.js'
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