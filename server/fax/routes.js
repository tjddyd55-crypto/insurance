import { validGrants, previewPolicy } from './policy.js'
import {
  mockAllowed,
  scenarios,
  number,
  providers,
  realSendAllowedFor,
  REAL_FAX_PROVIDERS,
  isKnownFaxProvider,
  mapTelnyxWebhookEvent,
  parsePopbillKstDateTime,
  verifyPopbillWebhookAuth,
} from './provider.js'
import {
  tx,
  settings,
  check,
  current,
  enqueue,
  work,
  finish,
  userFaxFeatureActive,
} from './service.js'

export async function saveCompany(db, req, input, save) {
  if (input.faxNumber === undefined) return save(db)
  const raw = input.faxNumber
  input.faxNumber = raw ? number(raw) : ''
  if (raw && !input.faxNumber)
    throw Object.assign(new Error('팩스번호 형식을 확인해 주세요.'), {
      faxStatus: 400,
    })
  return tx(db, async (client) => {
    const before = req.params.id
      ? (
          await client.query(
            'SELECT fax_number FROM insurance_companies WHERE id=$1 FOR UPDATE',
            [req.params.id],
          )
        ).rows[0]?.fax_number
      : null
    const row = await save(client)
    if ((before ?? '') !== input.faxNumber)
      await client.query(
        "INSERT INTO fax_audit(actor,action,details) VALUES($1,'company',$2)",
        [req.user.id, { id: row.id, before, after: input.faxNumber }],
      )
    return row
  })
}
export function registerFax(
  router,
  { pool, claimRequestMw, adminMw },
  loadCase,
) {
  const route = (fn) => async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      res.json(await fn(req))
    } catch (e) {
      res.status(e.faxStatus ?? 500).json({
        message: e.faxStatus ? e.message : '팩스 정보를 처리하지 못했습니다.',
      })
    }
  }
  const path = '/insurance-claim/cases/:caseId/faxes'
  const caseScoped = async (db, req) => {
    const id = Number(req.params.caseId)
    check(Number.isSafeInteger(id) && id > 0, '잘못된 청구 번호', 400)
    const row = await loadCase(db, req, id)
    check(
      row && row.customerId && row.gaId === req.insuranceClaimGaId,
      '청구를 찾을 수 없습니다.',
      404,
    )
    return row
  }
  router.get(
    path,
    ...claimRequestMw,
    route(async (req) => {
      const config = await settings(pool)
      if (
        !userFaxFeatureActive(config) ||
        !config.enabled ||
        config.blocked.includes(String(req.user.id))
      )
        return { enabled: false }
      const row = await caseScoped(pool, req)
      const docs = current(row)
      const { rows } = await pool.query(
        'SELECT id,fax_number FROM insurance_companies WHERE id=ANY($1::int[])',
        [docs.map((d) => d.companyId)],
      )
      const { rows: history } = await pool.query(
        `SELECT j.id,j.company,j.request_id,j.revision,j.recipient,j.pages,j.sent,j.status,j.reason,
 j.provider_status,j.created_at,j.completed_at,j.attempt,j.retry_of,j.auto_retry,j.next_retry_at,j.actor,u.display_name AS actor_name
 FROM fax_jobs j
 LEFT JOIN users u ON u.id::text=j.actor
 WHERE j.case_id=$1 AND j.ga_id=$2
 ORDER BY j.created_at DESC`,
        [row.id, row.gaId],
      )
      const realSend = realSendAllowedFor(config)
      return {
        enabled: true,
        realSend,
        mockMode: mockAllowed() && config.provider === 'mock',
        provider: config.provider,
        unit: config.unit,
        costConfirmed: realSend,
        history,
        docs: docs.map(({ key, ...d }) => {
          const reqRow = row.requests.find((r) => r.id === d.request)
          const manual = number(reqRow?.faxNumber)
          const companyFax = number(
            rows.find((r) => r.id === d.companyId)?.fax_number,
          )
          const recipient = manual ?? companyFax ?? ''
          const recipientSource = manual
            ? 'request'
            : companyFax
              ? 'company'
              : 'none'
          return {
            ...d,
            fileName: `${d.company}-claim.pdf`,
            recipient,
            recipientSource,
            last: history.find(
              (h) =>
                h.request_id === d.request && h.revision === d.revision,
            ),
          }
        }),
        disclaimer:
          '팩스 발송 완료는 보험사 접수·지급 완료를 의미하지 않습니다.',
      }
    }),
  )
  router.post(
    path,
    ...claimRequestMw,
    route(async (req) => {
      check(req.body?.confirmed === true, '발송할 수 없습니다.', 403)
      return tx(pool, async (db) => {
        const config = await settings(db, true)
        const mockOk =
          mockAllowed() &&
          config.provider === 'mock' &&
          config.enabled &&
          !config.blocked.includes(String(req.user.id))
        const realOk =
          realSendAllowedFor(config) &&
          config.enabled &&
          !config.blocked.includes(String(req.user.id))
        check(mockOk || realOk, '발송이 비활성화되어 있습니다.', 403)
        const row = await caseScoped(db, req)
        return enqueue(db, row, String(req.user.id), req.body.items, config)
      })
    }),
  )
  const admin = [
    ...adminMw,
    (req, res, next) =>
      req.user.role === 'SUPER_ADMIN' ? next() : res.sendStatus(403),
  ]
  router.get(
    '/admin/fax',
    ...admin,
    route(async (req) => {
      const config = await settings(pool)
      const gaFilter = req.query.gaId ? Number(req.query.gaId) : null
      const { rows } = await pool.query(
        `SELECT j.id,j.actor,j.ga_id,j.company,j.case_id,j.provider,j.pages,j.sent,j.status,j.created_at,j.reason,l.estimated,l.confirmed,l.billable,l.user_charge
 FROM fax_jobs j LEFT JOIN fax_ledger l ON j.id=l.job
 WHERE j.created_at>=($1::date::timestamp AT TIME ZONE 'Asia/Seoul')
 AND j.created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Seoul')
 AND ($3::int IS NULL OR j.ga_id=$3)
 ORDER BY j.created_at DESC`,
        [req.query.start, req.query.end, gaFilter],
      )
      const gaTotals = summarizeGaFaxTotals(rows)
      const active = providers.get(config.provider)
      let connectionStatus = null
      if (config.provider === 'telnyx') {
        const telnyx = providers.get('telnyx')
        const fromMasked = process.env.TELNYX_FROM_NUMBER
          ? `…${String(process.env.TELNYX_FROM_NUMBER).replace(/\D/g, '').slice(-4)}`
          : null
        connectionStatus = {
          ...(await telnyx.getConnectionStatus()),
          fromMasked,
        }
      } else if (config.provider === 'popbill') {
        const popbill = providers.get('popbill')
        const senderMasked = process.env.POPBILL_SENDER_NUMBER
          ? `…${String(process.env.POPBILL_SENDER_NUMBER).replace(/\D/g, '').slice(-4)}`
          : null
        connectionStatus = {
          ...(await popbill.getConnectionStatus()),
          senderMasked,
        }
      }
      const gates = {
        envProvider: process.env.FAX_PROVIDER ?? 'mock',
        envRealSend: process.env.FAX_REAL_SEND_ENABLED === 'true',
        configRealSend: config.realSend === true,
        allRealSend: realSendAllowedFor(config),
        popbillEnv: {
          linkId: Boolean(process.env.POPBILL_LINK_ID),
          secretKey: Boolean(process.env.POPBILL_SECRET_KEY),
          corpNum: Boolean(
            /^\d{10}$/.test(process.env.POPBILL_CORP_NUM ?? ''),
          ),
          senderNumber: Boolean(process.env.POPBILL_SENDER_NUMBER),
          userId: Boolean(process.env.POPBILL_USER_ID),
          webhookApiKey: Boolean(process.env.POPBILL_WEBHOOK_API_KEY),
          webhookBasic:
            Boolean(process.env.POPBILL_WEBHOOK_BASIC_USER) &&
            Boolean(process.env.POPBILL_WEBHOOK_BASIC_PASSWORD),
          isTest: process.env.POPBILL_IS_TEST !== 'false',
        },
        lguplusEnv: {
          docDir: Boolean(process.env.LGFAX_DOC_DIR),
          schemaEnabled: process.env.LGFAX_SCHEMA_ENABLED === 'true',
          senderNumber: Boolean(process.env.LGFAX_SENDER_NUMBER),
          senderName: Boolean(process.env.LGFAX_SENDER_NAME),
        },
      }
      return {
        config,
        rows,
        gaTotals,
        gaFilter,
        scenarios: [...scenarios, 'mixed'],
        balance: active?.getCapabilities().balance
          ? await active.getBalance()
          : null,
        simulations: monthlyPreview(rows, config),
        available: mockAllowed() || userFaxFeatureActive(config),
        real: realSendAllowedFor(config),
        providers: [...providers.keys()],
        gates,
        connectionStatus,
      }
    }),
  )
  router.put(
    '/admin/fax',
    ...admin,
    route(async (req) => {
      const {
        provider,
        enabled,
        scenario,
        unit,
        monthly,
        limit,
        userLimit,
        rate,
        sender,
        blocked,
        plan = 'free',
        price = 0,
        freePages = 0,
        grants = [],
        realSend = false,
      } = req.body
      check(
        isKnownFaxProvider(provider) &&
          typeof enabled === 'boolean' &&
          typeof realSend === 'boolean' &&
          (provider === 'mock'
            ? scenarios.includes(scenario) || scenario === 'mixed'
            : true) &&
          ['free', 'page', 'prepaid'].includes(plan) &&
          validGrants(grants) &&
          [price, freePages].every(
            (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12,
          ) &&
          [unit, monthly, limit, userLimit, rate].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          ) &&
          rate > 0 &&
          Array.isArray(blocked) &&
          blocked.every((x) => typeof x === 'string') &&
          (!sender || number(sender)),
        '설정값을 확인해 주세요.',
        400,
      )
      const config = {
        provider,
        enabled,
        realSend: REAL_FAX_PROVIDERS.includes(provider) ? realSend : false,
        scenario: provider === 'mock' ? scenario : 'success',
        unit,
        monthly,
        limit,
        userLimit,
        rate,
        sender: number(sender) ?? '',
        blocked,
        plan,
        price,
        freePages,
        grants: grants.map(({ actor, free, prepaid, limit }) => ({
          actor,
          free,
          prepaid,
          limit,
        })),
      }
      await tx(pool, async (db) => {
        await db.query('UPDATE fax_settings SET config=$1 WHERE id=1', [config])
        await db.query(
          "INSERT INTO fax_audit(actor,action,details) VALUES($1,'settings',$2)",
          [req.user.id, config],
        )
      })
      return { config }
    }),
  )
  router.get(
    '/insurance-claim/fax/usage',
    ...claimRequestMw,
    route(async (req) => ({
      usage: (
        await pool.query(
          `SELECT provider,count(*) jobs,sum(pages) pages,sum(j.sent) sent,sum(l.user_charge) charge FROM fax_jobs j LEFT JOIN fax_ledger l ON j.id=l.job WHERE ga_id=$1 AND actor=$2 GROUP BY provider`,
          [req.insuranceClaimGaId, req.user.id],
        )
      ).rows,
    })),
  )
  // Mock callbacks use canonical fields and a short-lived timestamp. No live vendor route.
  router.post(
    '/fax/webhook/mock',
    route(async (req) => {
      const { id, status, sent, timestamp } = req.body ?? {}
      const adapter = providers.get('mock')
      const bytes = Buffer.from(JSON.stringify([id, status, sent, timestamp]))
      check(
        mockAllowed() &&
          Number.isSafeInteger(timestamp) &&
          Math.abs(Date.now() - timestamp) < 300000 &&
          adapter.verifyWebhook(
            bytes,
            req.get('x-fax-signature'),
            process.env.FAX_MOCK_WEBHOOK_SECRET,
          ),
        '인증 실패',
        403,
      )
      check(
        ['SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELED'].includes(status),
        '결과 오류',
        400,
      )
      return tx(pool, async (db) => {
        const {
          rows: [job],
        } = await db.query(
          "SELECT * FROM fax_jobs WHERE provider='mock' AND provider_id=$1 FOR UPDATE",
          [id],
        )
        check(job, '작업 없음', 404)
        if (!job.completed_at) await finish(db, job, { status, sent })
        return { ok: true }
      })
    }),
  )
  router.post('/fax/webhook/telnyx', async (req, res) => {
    const out = await handleTelnyxFaxWebhook(pool, req)
    res.status(out.status).json(out.body)
  })
  router.post('/fax/webhook/popbill', async (req, res) => {
    const out = await handlePopbillFaxWebhook(pool, req)
    res.status(out.status).json(out.body)
  })
  const runWorker =
    process.env.NODE_ENV !== 'test' &&
    (mockAllowed() ||
      REAL_FAX_PROVIDERS.includes(process.env.FAX_PROVIDER ?? ''))
  if (runWorker) {
    const run = async () => {
      try {
        await work(pool)
      } catch {
        console.error('[fax] mock worker unavailable')
      } finally {
        setTimeout(run, 1200).unref()
      }
    }
    setTimeout(run, 1200).unref()
  }
}

/** @param {import('pg').Pool} pool @param {{ body: unknown, get: (name: string) => string | undefined }} req */
export async function handleTelnyxFaxWebhook(pool, req) {
  try {
    const raw = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body ?? {}))
    const headers = {
      'telnyx-signature-ed25519': req.get('telnyx-signature-ed25519'),
      'telnyx-timestamp': req.get('telnyx-timestamp'),
    }
    const adapter = providers.get('telnyx')
    if (!adapter.verifyWebhook(raw, headers))
      return { status: 401, body: { message: '인증 실패' } }
    const envelope = JSON.parse(raw.toString('utf8'))
    const data = envelope?.data
    const eventId = data?.id
    const eventType = data?.event_type
    const payload = data?.payload ?? {}
    const occurredAt = data?.occurred_at ? new Date(data.occurred_at) : null
    if (!eventId || !eventType)
      return { status: 400, body: { message: '형식 오류' } }
    await tx(pool, async (db) => {
      const inserted = await db.query(
        `INSERT INTO fax_webhook_events(event_id,provider,fax_id,event_type,occurred_at)
 VALUES($1,'telnyx',$2,$3,$4) ON CONFLICT DO NOTHING RETURNING event_id`,
        [eventId, String(payload.fax_id ?? ''), eventType, occurredAt],
      )
      if (!inserted.rows.length) return
      const faxId = payload.fax_id
      if (!faxId) return
      const {
        rows: [job],
      } = await db.query(
        `SELECT * FROM fax_jobs WHERE provider='telnyx' AND provider_id=$1 FOR UPDATE`,
        [String(faxId)],
      )
      if (!job) return
      if (payload.client_state) {
        const decoded = Buffer.from(String(payload.client_state), 'base64').toString(
          'utf8',
        )
        if (decoded !== job.id) return
      }
      const mapped = mapTelnyxWebhookEvent(eventType, payload, job.pages)
      await finish(db, job, mapped, {
        providerStatus: payload.status ?? null,
        lastEventAt: occurredAt,
      })
    })
    return { status: 200, body: { ok: true } }
  } catch {
    return { status: 200, body: { ok: true } }
  }
}

/** @param {import('pg').Pool} pool @param {{ body: unknown, get: (name: string) => string | undefined }} req */
export async function handlePopbillFaxWebhook(pool, req) {
  const okBody = { result: 'OK' }
  try {
    if (!verifyPopbillWebhookAuth(req, process.env))
      return { status: 401, body: { message: '인증 실패' } }
    const corpExpected = process.env.POPBILL_CORP_NUM
    if (!/^\d{10}$/.test(corpExpected ?? ''))
      return { status: 401, body: { message: '인증 실패' } }
    const raw = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(
          typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}),
        )
    let body
    try {
      body = JSON.parse(raw.toString('utf8'))
    } catch {
      return { status: 400, body: { message: '형식 오류' } }
    }
    const headerCorp =
      req.get('pb-webhook-corpnum') ?? req.get('Pb-Webhook-Corpnum')
    if (headerCorp && String(headerCorp) !== corpExpected)
      return { status: 401, body: { message: '인증 실패' } }
    if (String(body?.corpNum ?? '') !== corpExpected)
      return { status: 401, body: { message: '인증 실패' } }
    if (body?.eventType === 'MANUAL') return { status: 200, body: okBody }

    const eventId = req.get('pb-webhook-mid') ?? req.get('Pb-Webhook-MID')
    const receiptNum = body?.receiptNum ? String(body.receiptNum) : ''
    const requestNum = body?.requestNum ? String(body.requestNum) : ''
    if (!receiptNum && !requestNum) return { status: 200, body: okBody }

    const occurredAt =
      parsePopbillKstDateTime(body?.resultDT) ??
      parsePopbillKstDateTime(body?.eventDT) ??
      null

    const adapter = providers.get('popbill')
    await tx(pool, async (db) => {
      if (eventId) {
        const {
          rows: [existing],
        } = await db.query(
          `SELECT event_id FROM fax_webhook_events WHERE event_id=$1`,
          [eventId],
        )
        if (existing) return
      }
      let job = null
      if (receiptNum) {
        const {
          rows: [byReceipt],
        } = await db.query(
          `SELECT * FROM fax_jobs WHERE provider='popbill' AND provider_id=$1 FOR UPDATE`,
          [receiptNum],
        )
        job = byReceipt
      }
      if (!job && requestNum) {
        const {
          rows: [byRequest],
        } = await db.query(
          `SELECT * FROM fax_jobs WHERE provider='popbill' AND id=$1 AND provider_id IS NULL FOR UPDATE`,
          [requestNum],
        )
        job = byRequest
        if (job && receiptNum) {
          await db.query(
            `UPDATE fax_jobs SET provider_id=$2,updated_at=now() WHERE id=$1 AND provider_id IS NULL`,
            [job.id, receiptNum],
          )
          job.provider_id = receiptNum
        }
      }
      if (!job) return
      const queryJob =
        receiptNum && job.provider_id !== receiptNum
          ? { ...job, provider_id: receiptNum }
          : job
      const polled = await adapter.requeryFaxJob(queryJob)
      await finish(db, job, polled, {
        providerStatus: polled.providerStatus,
        lastEventAt: occurredAt,
      })
      if (eventId) {
        await db.query(
          `INSERT INTO fax_webhook_events(event_id,provider,fax_id,event_type,occurred_at)
 VALUES($1,'popbill',$2,$3,$4) ON CONFLICT DO NOTHING`,
          [
            eventId,
            receiptNum || requestNum,
            String(body?.eventType ?? 'RESULT'),
            occurredAt,
          ],
        )
      }
    })
    return { status: 200, body: okBody }
  } catch (err) {
    if (err?.faxWebhookRetry) return { status: 500, body: { message: 'retry' } }
    return { status: 500, body: { message: 'retry' } }
  }
}

function summarizeGaFaxTotals(rows) {
  const byGa = new Map()
  for (const row of rows) {
    const gaId = Number(row.ga_id)
    const group = byGa.get(gaId) ?? {
      gaId,
      jobs: 0,
      success: 0,
      failed: 0,
      pages: 0,
      sent: 0,
      estimated: 0n,
    }
    group.jobs += 1
    group.pages += Number(row.pages ?? 0)
    group.sent += Number(row.sent ?? 0)
    if (row.status === 'SUCCESS') group.success += 1
    if (['FAILED', 'CANCELED'].includes(String(row.status))) group.failed += 1
    group.estimated += BigInt(row.estimated ?? 0)
    byGa.set(gaId, group)
  }
  return Array.from(byGa.values(), (g) => ({
    ...g,
    estimated: g.estimated.toString(),
  }))
}

function monthlyPreview(rows, config) {
  const groups = new Map()
  for (const row of rows) {
    const month = new Date(new Date(row.created_at).getTime() + 32400000)
      .toISOString()
      .slice(0, 7)
    const key = JSON.stringify([month, row.actor])
    const group = groups.get(key) ?? { month, actor: row.actor, sent: 0 }
    group.sent += row.sent
    groups.set(key, group)
  }
  return Array.from(groups.values(), (group) => ({
    ...group,
    ...previewPolicy(config, group.actor, group.sent),
  }))
}
