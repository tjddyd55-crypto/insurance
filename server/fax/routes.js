import { validGrants, previewPolicy } from './policy.js'
import { mockAllowed, scenarios, number, providers } from './provider.js'
import {
  tx,
  settings,
  check,
  current,
  enqueue,
  work,
  finish,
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
  const owner = async (db, req) => {
    const id = Number(req.params.caseId)
    check(Number.isSafeInteger(id) && id > 0, '잘못된 청구 번호', 400)
    const row = await loadCase(db, req, id)
    check(
      row &&
        row.customerId &&
        row.gaId === req.insuranceClaimGaId &&
        row.createdBy === String(req.user.id),
      '청구를 찾을 수 없습니다.',
      404,
    )
    return row
  }
  router.get(
    path,
    ...claimRequestMw,
    route(async (req) => {
      if (!mockAllowed()) return { enabled: false }
      const config = await settings(pool)
      if (!config.enabled || config.blocked.includes(String(req.user.id)))
        return { enabled: false }
      const row = await owner(pool, req)
      const docs = current(row)
      const { rows } = await pool.query(
        'SELECT id,fax_number FROM insurance_companies WHERE id=ANY($1::int[])',
        [docs.map((d) => d.companyId)],
      )
      const { rows: history } = await pool.query(
        'SELECT id,company,request_id,revision,recipient,pages,sent,status,reason,created_at,completed_at FROM fax_jobs WHERE case_id=$1 AND actor=$2 AND ga_id=$3 ORDER BY created_at DESC',
        [row.id, row.createdBy, row.gaId],
      )
      return {
        enabled: true,
        history,
        docs: docs.map(({ key, ...d }) => ({
          ...d,
          recipient:
            number(rows.find((r) => r.id === d.companyId)?.fax_number) ?? '',
          last: history.find((h) => h.revision === d.revision),
        })),
      }
    }),
  )
  router.post(
    path,
    ...claimRequestMw,
    route(async (req) => {
      check(
        mockAllowed() && req.body?.confirmed === true,
        '발송할 수 없습니다.',
        403,
      )
      return tx(pool, async (db) => {
        const config = await settings(db, true)
        check(
          config.provider === 'mock' &&
            config.enabled &&
            !config.blocked.includes(String(req.user.id)),
          '발송이 비활성화되어 있습니다.',
          403,
        )
        const row = await owner(db, req)
        return enqueue(db, row, row.createdBy, req.body.items, config)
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
      const { rows } = await pool.query(
        `SELECT j.id,j.actor,j.ga_id,j.company,j.case_id,j.provider,j.pages,j.sent,j.status,j.created_at,j.reason,l.estimated,l.confirmed,l.billable,l.user_charge
 FROM fax_jobs j LEFT JOIN fax_ledger l ON j.id=l.job
 WHERE j.created_at>=($1::date::timestamp AT TIME ZONE 'Asia/Seoul') AND j.created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Seoul') ORDER BY j.created_at DESC`,
        [req.query.start, req.query.end],
      )
      return {
        config,
        rows,
        scenarios: [...scenarios, 'mixed'],
        balance: providers.get(config.provider)?.getCapabilities().balance
          ? await providers.get(config.provider).getBalance()
          : null,
        simulations: monthlyPreview(rows, config),
        available: mockAllowed(),
        real: false,
        providers: [...providers.keys()],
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
      } = req.body
      check(
        provider === 'mock' &&
          typeof enabled === 'boolean' &&
          (scenarios.includes(scenario) || scenario === 'mixed') &&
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
        scenario,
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
  if (mockAllowed() && process.env.NODE_ENV !== 'test') {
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
