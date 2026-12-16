import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import {
  LguplusFaxProvider,
  mapLguplusFaxResult,
  LGFAX_MAX_BYTES,
} from './lguplusProvider.js'
import {
  lguplusRealSendAllowed,
  lguplusEnvReady,
} from './lguplusGates.js'
import {
  buildLgfaxPostgresDdl,
  ensureLguplusFaxSchema,
  resolveLgfaxSchemaName,
} from './lguplusSchema.js'
import {
  providers,
  realSendAllowedFor,
  REAL_FAX_PROVIDERS,
  KNOWN_FAX_PROVIDERS,
  STUB_FAX_PROVIDERS,
  recipientInAllowlist,
} from './provider.js'
import { work, workRealProvider } from './service.js'

async function makePdfBytes(pageCount) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pageCount; i += 1) doc.addPage()
  return Buffer.from(await doc.save())
}

function ignoreTx(sql) {
  return sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK'
}

function lguplusEnv(over = {}) {
  return {
    FAX_PROVIDER: 'lguplus',
    FAX_FEATURE_ENABLED: 'true',
    FAX_REAL_SEND_ENABLED: 'true',
    LGFAX_DOC_DIR: '/tmp/lgfax-send',
    LGFAX_SCHEMA_ENABLED: 'true',
    NODE_ENV: 'test',
    ...over,
  }
}

test('schema name validation and DDL scope', () => {
  assert.equal(resolveLgfaxSchemaName({ LGFAX_DB_SCHEMA: 'lgfax' }), 'lgfax')
  assert.throws(() => resolveLgfaxSchemaName({ LGFAX_DB_SCHEMA: '1invalid' }))
  const ddl = buildLgfaxPostgresDdl('lgfax')
  assert.match(ddl, /CREATE SCHEMA IF NOT EXISTS lgfax/)
  assert.match(ddl, /onefc_fax_map/)
  assert.doesNotMatch(ddl, /fax_jobs/)
})

test('ensureLguplusFaxSchema runs idempotent DDL statements', async () => {
  const ran = []
  const db = {
    query: async (sql) => {
      ran.push(sql.replace(/\s+/g, ' ').trim())
      return { rows: [] }
    },
  }
  await ensureLguplusFaxSchema(db, { LGFAX_DB_SCHEMA: 'lgfax' })
  assert.ok(ran.length >= 8)
  assert.ok(ran.some((s) => s.includes('CREATE SCHEMA IF NOT EXISTS lgfax')))
  assert.ok(ran.some((s) => s.includes('fc_meta_tran')))
})

test('lguplus capabilities and balance', () => {
  const p = new LguplusFaxProvider(lguplusEnv())
  const caps = p.getCapabilities()
  assert.equal(caps.real, true)
  assert.equal(caps.cancel, false)
  assert.equal(caps.webhook, false)
  assert.equal(caps.balance, false)
  assert.equal(p.getBalance(), null)
  assert.equal(p.estimateCost(3, 10n), '30')
  assert.equal(p.normalizeStatus('SUCCESS'), 'SUCCESS')
  assert.equal(p.normalizeStatus('nope'), 'UNKNOWN')
})

test('gates default off and each condition', () => {
  const cfg = { provider: 'lguplus', realSend: true, enabled: true }
  assert.equal(lguplusRealSendAllowed(cfg, {}), false)
  assert.equal(lguplusEnvReady({}), false)
  const env = lguplusEnv()
  assert(lguplusRealSendAllowed(cfg, env))
  assert(lguplusEnvReady(env))
  assert.equal(
    lguplusRealSendAllowed(cfg, lguplusEnv({ FAX_REAL_SEND_ENABLED: 'false' })),
    false,
  )
  assert.equal(
    lguplusRealSendAllowed(
      { ...cfg, realSend: false },
      env,
    ),
    false,
  )
  assert.equal(
    lguplusRealSendAllowed(
      { ...cfg, provider: 'mock' },
      env,
    ),
    false,
  )
  assert.equal(
    lguplusRealSendAllowed(cfg, lguplusEnv({ LGFAX_DOC_DIR: '' })),
    false,
  )
  assert.equal(
    lguplusRealSendAllowed(cfg, lguplusEnv({ LGFAX_SCHEMA_ENABLED: 'false' })),
    false,
  )
})

test('provider registry and real provider list', () => {
  const config = { provider: 'lguplus', realSend: true, enabled: true }
  assert(REAL_FAX_PROVIDERS.includes('lguplus'))
  assert(!STUB_FAX_PROVIDERS.includes('lguplus'))
  assert(KNOWN_FAX_PROVIDERS.includes('lguplus'))
  assert(providers.has('lguplus'))
  assert.equal(realSendAllowedFor(config, lguplusEnv()), true)
})

test('mapLguplusFaxResult statuses and failure codes', () => {
  assert.deepEqual(mapLguplusFaxResult({ tr_sendstat: '0' }, 2), {
    status: 'ACCEPTED',
    sent: 0,
    providerStatus: '0',
  })
  assert.deepEqual(mapLguplusFaxResult({ tr_sendstat: '1' }, 2), {
    status: 'SENDING',
    sent: 0,
    providerStatus: '1',
  })
  assert.deepEqual(
    mapLguplusFaxResult({ tr_sendstat: '2', tr_rsltstat: '0', tr_pagecnt: 2 }, 2),
    { status: 'SUCCESS', sent: 2, providerStatus: '0' },
  )
  assert.deepEqual(
    mapLguplusFaxResult({ tr_sendstat: '2', tr_rsltstat: '0', tr_pagecnt: 1 }, 2),
    {
      status: 'PARTIAL_SUCCESS',
      sent: 1,
      reason: '일부 페이지만 전송되었습니다.',
      providerStatus: '0',
    },
  )
  assert.deepEqual(
    mapLguplusFaxResult({ tr_sendstat: '2', tr_rsltstat: '136' }, 2),
    { status: 'CANCELED', sent: 0, providerStatus: '136' },
  )
  const busy = mapLguplusFaxResult({ tr_sendstat: '2', tr_rsltstat: '103' }, 2)
  assert.equal(busy.status, 'FAILED')
  assert.match(busy.reason, /통화/)
  const conv = mapLguplusFaxResult({ tr_sendstat: '2', tr_rsltstat: '911' }, 2)
  assert.match(conv.reason, /변환/)
})

test('sendFax rejects oversize and missing doc dir', async () => {
  const p = new LguplusFaxProvider(lguplusEnv({ LGFAX_DOC_DIR: '' }))
  const onePage = await makePdfBytes(1)
  await assert.rejects(
    () =>
      p.sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: onePage,
      }),
    (e) => e.faxHttpStatus === 503,
  )
  const big = new LguplusFaxProvider(lguplusEnv())
  await assert.rejects(
    () =>
      big.sendFax({
        id: randomUUID(),
        recipient: '0212345678',
        bytes: Buffer.alloc(LGFAX_MAX_BYTES + 1),
      }),
    (e) =>
      e.faxHttpStatus === 400 &&
      String(e.message).includes('7MB'),
  )
})

async function sendFaxWithQueryMock(dir, bytes) {
  const tx = []
  const query = async (sql) => {
    if (ignoreTx(sql)) {
      tx.push(sql)
      return { rows: [] }
    }
    const flat = sql.replace(/\s+/g, ' ')
    if (flat.includes('nextval')) return { rows: [{ batch_id: 11 }] }
    return { rows: [] }
  }
  const p = new LguplusFaxProvider(lguplusEnv(), { query, docDir: dir })
  const res = await p.sendFax({
    id: randomUUID(),
    recipient: '0212345678',
    bytes,
  })
  return { res, tx }
}

test('sendFax rejects unparseable PDF', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgfax-'))
  const p = new LguplusFaxProvider(lguplusEnv(), { docDir: dir })
  try {
    await assert.rejects(
      () =>
        p.sendFax({
          id: randomUUID(),
          recipient: '0212345678',
          bytes: Buffer.from('not-a-pdf'),
        }),
      (e) =>
        e.faxHttpStatus === 400 &&
        String(e.message).includes('통합 PDF를 다시 생성해 주세요'),
    )
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('sendFax accepts multi-page PDFs (31 and 60 pages)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgfax-'))
  try {
    for (const pageCount of [31, 60]) {
      const pdf = await makePdfBytes(pageCount)
      const { res, tx } = await sendFaxWithQueryMock(dir, pdf)
      assert.equal(res.status, 'ACCEPTED', `pages=${pageCount}`)
      assert.deepEqual(tx, ['BEGIN', 'COMMIT'], `pages=${pageCount}`)
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('sendFax allows PDF between 2MB and 7MB for size guard', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgfax-'))
  const twoMb = 2 * 1024 * 1024
  const target = twoMb + 512 * 1024
  try {
    let bytes = await makePdfBytes(1)
    if (bytes.length < target) {
      bytes = Buffer.concat([
        bytes,
        Buffer.alloc(target - bytes.length, 0),
      ])
    }
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
    assert.ok(doc.getPageCount() >= 1)
    assert.ok(bytes.length > twoMb)
    assert.ok(bytes.length <= LGFAX_MAX_BYTES)

    let accepted = false
    try {
      const { res } = await sendFaxWithQueryMock(dir, bytes)
      assert.equal(res.status, 'ACCEPTED')
      accepted = true
    } catch (e) {
      assert.ok(
        !String(e.message).includes('7MB'),
        `unexpected size rejection: ${e.message}`,
      )
    }
    assert.ok(
      accepted,
      'expected send to succeed or fail for non-size reasons only',
    )
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('sendFax writes file and meta stat - then 0', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgfax-'))
  const jobId = randomUUID()
  const steps = []
  const query = async (sql, params) => {
    if (ignoreTx(sql)) return { rows: [] }
    const flat = sql.replace(/\s+/g, ' ')
    if (flat.includes('nextval')) {
      steps.push('nextval')
      return { rows: [{ batch_id: 99 }] }
    }
    if (flat.includes('INSERT') && flat.includes('fc_meta_tran')) {
      steps.push('meta_insert')
      assert.match(flat, /tr_sendstat.*'-'/)
    }
    if (flat.includes('INSERT') && flat.includes('fc_msg_tran')) steps.push('msg_insert')
    if (flat.includes('onefc_fax_map')) steps.push('map_insert')
    if (flat.includes('UPDATE') && flat.includes("tr_sendstat = '0'")) {
      steps.push('meta_ready')
    }
    return { rows: [] }
  }
  const env = lguplusEnv({ LGFAX_DOC_DIR: dir })
  const p = new LguplusFaxProvider(env, { query, docDir: dir })
  const pdf = await makePdfBytes(1)
  const res = await p.sendFax({
    id: jobId,
    recipient: '0212345678',
    bytes: pdf,
  })
  assert.equal(res.providerId, '99')
  assert.equal(res.status, 'ACCEPTED')
  const file = path.join(dir, `${jobId}.pdf`)
  assert.equal(Buffer.compare(await fs.readFile(file), pdf), 0)
  assert.deepEqual(steps, [
    'nextval',
    'meta_insert',
    'msg_insert',
    'map_insert',
    'meta_ready',
  ])
  await fs.rm(dir, { recursive: true, force: true })
})

test('sendFax removes file when DB fails', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgfax-'))
  const jobId = randomUUID()
  const query = async (sql) => {
    if (ignoreTx(sql)) return { rows: [] }
    const flat = sql.replace(/\s+/g, ' ')
    if (flat.includes('nextval')) return { rows: [{ batch_id: 1 }] }
    if (flat.includes('onefc_fax_map')) throw new Error('db down')
    return { rows: [] }
  }
  const p = new LguplusFaxProvider(lguplusEnv(), { query, docDir: dir })
  const pdf = await makePdfBytes(1)
  await assert.rejects(() =>
    p.sendFax({
      id: jobId,
      recipient: '0212345678',
      bytes: pdf,
    }),
  )
  await assert.rejects(() => fs.stat(path.join(dir, `${jobId}.pdf`)))
  await fs.rm(dir, { recursive: true, force: true })
})

test('sendFax rolls back meta ready stat on injected-query transaction failure', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgfax-'))
  const jobId = randomUUID()
  let metaSendStat = null
  let txBackup = null
  const query = async (sql) => {
    if (sql === 'BEGIN') {
      txBackup = metaSendStat
      return { rows: [] }
    }
    if (sql === 'ROLLBACK') {
      metaSendStat = txBackup
      return { rows: [] }
    }
    if (sql === 'COMMIT') return { rows: [] }
    const flat = sql.replace(/\s+/g, ' ')
    if (flat.includes('nextval')) return { rows: [{ batch_id: 5 }] }
    if (flat.includes('INSERT') && flat.includes('fc_meta_tran')) {
      metaSendStat = '-'
    }
    if (flat.includes('UPDATE') && flat.includes("tr_sendstat = '0'")) {
      metaSendStat = '0'
    }
    if (flat.includes('onefc_fax_map')) throw new Error('map failed')
    return { rows: [] }
  }
  const p = new LguplusFaxProvider(lguplusEnv(), { query, docDir: dir })
  const pdf = await makePdfBytes(1)
  await assert.rejects(() =>
    p.sendFax({
      id: jobId,
      recipient: '0212345678',
      bytes: pdf,
    }),
  )
  assert.notEqual(metaSendStat, '0')
  await assert.rejects(() => fs.stat(path.join(dir, `${jobId}.pdf`)))
  await fs.rm(dir, { recursive: true, force: true })
})

test('getFaxStatus recovers batch via map and receiptNum', async () => {
  const jobId = randomUUID()
  const query = async (sql, params) => {
    const flat = sql.replace(/\s+/g, ' ')
    if (flat.includes('onefc_fax_map')) {
      return { rows: [{ batch_id: 77 }] }
    }
    if (flat.includes('fc_msg_tran')) {
      return {
        rows: [{ tr_sendstat: '2', tr_rsltstat: '0', tr_pagecnt: 2 }],
      }
    }
    return { rows: [] }
  }
  const p = new LguplusFaxProvider(lguplusEnv(), { query })
  const status = await p.getFaxStatus({ id: jobId, pages: 2 })
  assert.equal(status.status, 'SUCCESS')
  assert.equal(status.sent, 2)
  assert.equal(status.receiptNum, '77')
})

test('recipient allowlist unchanged for lguplus path', () => {
  const prev = process.env.FAX_RECIPIENT_ALLOWLIST
  process.env.FAX_RECIPIENT_ALLOWLIST = '0212345678,0311112222'
  try {
    assert(recipientInAllowlist('0212345678'))
    assert(!recipientInAllowlist('0299998888'))
  } finally {
    if (prev === undefined) delete process.env.FAX_RECIPIENT_ALLOWLIST
    else process.env.FAX_RECIPIENT_ALLOWLIST = prev
  }
})

test('FAX_PROVIDER=lguplus worker idle when real send gated off', async () => {
  const prev = { ...process.env }
  Object.assign(process.env, lguplusEnv({ LGFAX_SCHEMA_ENABLED: 'false' }))
  let sendCalled = false
  const pool = {
    connect: async () => {
      const client = {
        release: () => {},
        query: async (sql) => {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK')
            return { rows: [] }
          if (String(sql).includes('fax_settings')) {
            return {
              rows: [
                {
                  config: {
                    enabled: true,
                    provider: 'lguplus',
                    realSend: true,
                    blocked: [],
                  },
                },
              ],
            }
          }
          return { rows: [] }
        },
      }
      return client
    },
  }
  const original = providers.get('lguplus').sendFax
  providers.get('lguplus').sendFax = async () => {
    sendCalled = true
    return { providerId: 'bad', status: 'ACCEPTED' }
  }
  try {
    await work(pool)
    assert.equal(sendCalled, false)
    await workRealProvider(pool, async () => Buffer.from(''), 'lguplus')
    assert.equal(sendCalled, false)
  } finally {
    providers.get('lguplus').sendFax = original
    Object.assign(process.env, prev)
  }
})