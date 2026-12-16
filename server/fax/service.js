import {
  sanitizeInsuranceStorageUserId,
  INSURANCE_CLAIM_REQUEST_CATEGORY,
} from '../storage/insuranceStorageKeys.js'
import { randomUUID, createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { getCaseById } from '../insurance-claim/repository/insuranceClaimCaseRepo.js'
import { enrichCaseRequestsWithPdfStale } from '../insurance-claim/claimPdfStale.js'
import {
  getClaimDocumentObject,
  isGeneratedClaimDocumentKey,
} from '../insurance-claim/storage/claimDocumentStorage.js'
import {
  number,
  finalStates,
  providers,
  mockAllowed,
  realSendAllowedFor,
  REAL_FAX_PROVIDERS,
  recipientInAllowlist,
  realSendGateMessage,
  allowlistRejectMessage,
} from './provider.js'
import { syncClaimFaxStatusForRequest } from './faxClaimStatusSync.js'
import { scheduleAutoRetryIfNeeded } from './faxAutoRetry.js'
import { notifyFaxSendFailedIfNeeded } from './faxNotifications.js'

const GIVE_UP_UNKNOWN_REASON =
  '24시간 동안 발송 결과를 확인하지 못했습니다. 보험사 수신 여부를 확인한 뒤 필요하면 재전송하세요.'

/** @param {{ status?: string, completed_at?: unknown, next_retry_at?: unknown } | null | undefined} last */
function scheduledAutoRetryPending(last) {
  if (!last || last.status !== 'QUEUED' || last.completed_at) return false
  if (!last.next_retry_at) return false
  return new Date(last.next_retry_at).getTime() > Date.now()
}

/** @param {{ status?: string, provider_status?: string | null } | null | undefined} last */
function resendNeedsDuplicateConfirm(last) {
  if (!last) return false
  if (last.status === 'SUCCESS') return true
  if (last.status === 'PARTIAL_SUCCESS') return true
  if (last.status === 'UNKNOWN') return true
  if (last.status === 'FAILED' && last.provider_status === 'RESULT_UNKNOWN') return true
  return false
}

/** @param {{ status?: string } | null | undefined} last */
function duplicateConfirmMessage(last) {
  if (last?.status === 'SUCCESS') {
    return '이미 발송 완료된 건입니다. 다시 보내시겠습니까?'
  }
  return '이미 발송되었을 수 있는 건입니다. 보험사 수신 여부를 확인했나요? 다시 보내시겠습니까?'
}

export function check(
  condition,
  message = '청구 정보가 변경되었습니다. 다시 확인해 주세요.',
  status = 409,
) {
  if (!condition) throw Object.assign(new Error(message), { faxStatus: status })
}
export async function tx(pool, fn) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const value = await fn(db)
    await db.query('COMMIT')
    return value
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function current(row) {
  return row.requests.flatMap((r) => {
    const meta = r.generatedDocumentMetadata
    const doc = meta?.documents?.find((d) => d.kind === 'full')
    if (
      !r.generated ||
      r.pdfStale !== false ||
      !doc?.pageCount ||
      !isGeneratedClaimDocumentKey(doc.storageKey) ||
      !doc.storageKey.startsWith(
        `insurance/claim-requests/${sanitizeInsuranceStorageUserId(row.createdBy)}/${r.id}/${INSURANCE_CLAIM_REQUEST_CATEGORY.GENERATED}/full-`,
      ) ||
      doc.storageKey.includes('..')
    )
      return []
    return [
      {
        request: r.id,
        companyId: r.insuranceCompanyId,
        company: r.companyName,
        pages: doc.pageCount,
        key: doc.storageKey,
        revision: hash(
          JSON.stringify([
            r.id,
            meta.generation,
            meta.generatedAt,
            doc.storageKey,
            meta.signatureFingerprint,
            meta.attachmentFingerprint,
          ]),
        ),
      },
    ]
  })
}
async function read(doc) {
  const bytes = await getClaimDocumentObject(doc.key)
  check(
    bytes?.length &&
      (await PDFDocument.load(bytes)).getPageCount() === doc.pages,
    '통합 PDF를 다시 생성해 주세요.',
  )
  return bytes
}
export async function settings(db, lock = false) {
  const { rows } = await db.query(
    'SELECT config FROM fax_settings WHERE id=1' + (lock ? ' FOR UPDATE' : ''),
  )
  return {
    enabled: true,
    provider: 'mock',
    freePages: 0,
    price: 0,
    plan: 'free',
    grants: [],
    unit: 0,
    monthly: 0,
    limit: 0,
    rate: 30,
    userLimit: 0,
    sender: '',
    scenario: 'success',
    blocked: [],
    realSend: false,
    ...rows[0]?.config,
  }
}
export function userFaxFeatureActive(config, env = process.env) {
  if (!config.enabled) return false
  if (mockAllowed(env) && config.provider === 'mock') return true
  if (config.provider === 'telnyx' && env.FAX_PROVIDER === 'telnyx') return true
  if (config.provider === 'popbill' && env.FAX_PROVIDER === 'popbill') return true
  if (config.provider === 'lguplus' && env.FAX_PROVIDER === 'lguplus') return true
  return false
}
export async function enqueue(db, row, actor, items, config, load = read) {
  check(
    Array.isArray(items) &&
      items.length > 0 &&
      items.length <= row.requests.length,
    '대상을 확인해 주세요.',
    400,
  )
  if (REAL_FAX_PROVIDERS.includes(config.provider))
    check(realSendAllowedFor(config), realSendGateMessage(), 403)
  const batch = randomUUID(),
    docs = current(row)
  let requested = 0
  /** @type {string[]} */
  const createdJobIds = []
  /** @type {number[]} */
  const touchedRequests = []
  for (const item of items) {
    const doc = docs.find(
      (d) => d.request === item?.request && d.revision === item.revision,
    )
    check(doc, '최신 통합 PDF를 다시 확인해 주세요.')
    const recipient = number(item.recipient)
    check(recipient, '팩스번호를 확인해 주세요.', 400)
    if (REAL_FAX_PROVIDERS.includes(config.provider))
      check(
        recipientInAllowlist(recipient),
        allowlistRejectMessage(),
        403,
      )
    const {
      rows: [lastRow],
    } = await db.query(
      `SELECT id, status, provider_status, next_retry_at, completed_at
 FROM fax_jobs WHERE request_id=$1 AND revision=$2 ORDER BY created_at DESC LIMIT 1`,
      [doc.request, doc.revision],
    )
    let last = lastRow
    if (scheduledAutoRetryPending(last)) {
      if (item.cancelScheduledRetry === true) {
        const {
          rows: [canceled],
        } = await db.query(
          `UPDATE fax_jobs SET status='CANCELED',reason=$2,completed_at=now(),updated_at=now(),failure_notified_at=now()
 WHERE id=$1 AND status='QUEUED' AND completed_at IS NULL AND next_retry_at>now()
 RETURNING id`,
          [
            last.id,
            '사용자가 자동 재시도를 취소했습니다.',
          ],
        )
        check(canceled, '자동 재시도가 예정되어 있습니다.', 409)
        last = { ...last, status: 'CANCELED', completed_at: new Date() }
      } else {
        check(false, '자동 재시도가 예정되어 있습니다.', 409)
      }
    }
    const inProgress =
      last &&
      !finalStates.includes(last.status) &&
      last.status !== 'UNKNOWN'
    check(!inProgress, '이전 발송이 아직 진행 중입니다.', 409)
    if (resendNeedsDuplicateConfirm(last)) {
      check(item.confirmDuplicate === true, duplicateConfirmMessage(last), 409)
    }
    const resendOk =
      finalStates.includes(last?.status) || last?.status === 'UNKNOWN'
    check(
      !last
        ? !item.previous
        : resendOk && item.previous === last.id && item.resend === true,
      '중복 요청이거나 재발송 확인이 필요합니다.',
    )
    const bytes = await load(doc)
    requested += doc.pages
    const jobId = randomUUID()
    const {
      rows: [inserted],
    } = await db.query(
      `INSERT INTO fax_jobs(id,batch,ga_id,actor,customer_id,case_id,request_id,company_id,company,revision,file_hash,file_key,pages,recipient,provider,scenario,unit,attempt)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
      [
        jobId,
        batch,
        row.gaId,
        actor,
        row.customerId,
        row.id,
        doc.request,
        doc.companyId,
        doc.company,
        doc.revision,
        hash(bytes),
        doc.key,
        doc.pages,
        recipient,
        config.provider,
        config.scenario === 'mixed'
          ? item === items[0]
            ? 'success'
            : 'busy'
          : config.scenario,
        config.unit,
        last?.id ?? 'first',
      ],
    )
    if (inserted?.id) {
      createdJobIds.push(String(inserted.id))
      touchedRequests.push(doc.request)
    }
    await syncClaimFaxStatusForRequest(db, doc.request)
    await db.query(
      "INSERT INTO fax_audit(actor,action,details) VALUES($1,$2,$3)",
      [
        actor,
        last ? 'resend' : 'send',
        {
          jobIds: [jobId],
          requestIds: [doc.request],
          company: doc.company,
          recipient,
          pages: doc.pages,
          attempt: last?.id ?? 'first',
        },
      ],
    )
  }
  const userLimit =
    config.grants?.find((entry) => entry.actor === actor)?.limit ||
    config.userLimit
  if (config.limit || userLimit) {
    const {
      rows: [usage],
    } = await db.query(
      `SELECT sum(pages) total,sum(pages) FILTER(WHERE actor=$1) personal FROM fax_jobs WHERE provider=$2 AND created_at>=date_trunc('month',now(),'Asia/Seoul')`,
      [actor, config.provider],
    )
    check(
      (!config.limit || Number(usage.total) <= config.limit) &&
        (!userLimit || Number(usage.personal) <= userLimit),
      '월 발송 한도 초과',
    )
  }
  return { batch, requested }
}
export async function finish(db, job, result, meta = {}) {
  if (finalStates.includes(job.status)) return
  const adapter = providers.get(job.provider)
  if (!adapter) return
  const status = adapter.normalizeStatus(result.status)
  const terminal = finalStates.includes(status)
  check(
    Number.isInteger(result.sent) &&
      result.sent >= 0 &&
      result.sent <= job.pages &&
      (status !== 'SUCCESS' || result.sent === job.pages) &&
      (status !== 'PARTIAL_SUCCESS' ||
        (result.sent > 0 && result.sent < job.pages)) &&
      (['SUCCESS', 'PARTIAL_SUCCESS'].includes(status) || result.sent === 0),
  )
  const providerStatus = meta.providerStatus ?? result.providerStatus ?? null
  const lastEventAt = meta.lastEventAt ?? null
  const changed = await db.query(
    `UPDATE fax_jobs SET status=$2,sent=$3,reason=$4,updated_at=now(),
 provider_status=COALESCE($6,provider_status),
 last_event_at=COALESCE($7,last_event_at),
 completed_at=CASE WHEN $5 THEN now() END
 WHERE id=$1 AND completed_at IS NULL RETURNING id`,
    [
      job.id,
      status,
      result.sent,
      result.reason ?? null,
      terminal,
      providerStatus,
      lastEventAt,
    ],
  )
  if (terminal && changed.rows.length) {
    const billable = result.sent
    await db.query(
      `INSERT INTO fax_ledger(job,sent,billable,estimated,user_charge) VALUES($1,$2,$2,$3,0) ON CONFLICT DO NOTHING`,
      [
        job.id,
        result.sent,
        adapter.estimateCost(billable, job.unit),
      ],
    )
    await syncClaimFaxStatusForRequest(db, job.request_id)
    const finishedJob = { ...job, status }
    const retried = await scheduleAutoRetryIfNeeded(db, finishedJob, result)
    if (!retried) await notifyFaxSendFailedIfNeeded(db, finishedJob)
  } else if (changed.rows.length) {
    await syncClaimFaxStatusForRequest(db, job.request_id)
  }
}
async function resolveJobPdf(db, job) {
  const row = await getCaseById(db, job.ga_id, job.case_id, {
    clause: 'TRUE',
    params: [],
  })
  if (
    !row ||
    row.gaId !== job.ga_id ||
    row.customerId !== job.customer_id
  )
    return null
  const doc = current(await enrichCaseRequestsWithPdfStale(db, row)).find(
    (d) =>
      d.request === job.request_id &&
      d.companyId === job.company_id &&
      d.revision === job.revision &&
      d.key === job.file_key,
  )
  return doc ? read(doc) : null
}

export async function work(pool, resolve = resolveJobPdf) {
  if (mockAllowed())
    return tx(pool, async (db) => {
      const config = await settings(db, true)
      if (!config.enabled || config.provider !== 'mock') return
      const {
        rows: [job],
      } = await db.query(
        `SELECT * FROM fax_jobs WHERE provider='mock' AND completed_at IS NULL AND
 (status='QUEUED' OR updated_at<now()-interval '2 seconds') AND
 (status!='QUEUED' OR ((next_retry_at IS NULL OR next_retry_at<=now()) AND (SELECT count(*) FROM fax_jobs WHERE provider_id IS NOT NULL AND updated_at>now()-interval '1 minute')<$1))
 ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [config.rate],
      )
      if (!job) return
      const adapter = providers.get(job.provider)
      if (job.status !== 'QUEUED') {
        await finish(db, job, await adapter.getFaxStatus(job))
        return
      }
      const bytes = await resolve(db, job).catch(() => null)
      if (
        !bytes ||
        hash(bytes) !== job.file_hash ||
        config.blocked.includes(job.actor)
      ) {
        return finish(db, job, {
          status: 'FAILED',
          sent: 0,
          reason: '권한 또는 최신 PDF 확인 필요',
        })
      }
      const result = await adapter.sendFax({ id: job.id, ...job, bytes })
      await db.query(
        "UPDATE fax_jobs SET provider_id=$2,status='ACCEPTED',updated_at=now() WHERE id=$1",
        [job.id, result.providerId],
      )
    })
  const envProvider = process.env.FAX_PROVIDER
  if (REAL_FAX_PROVIDERS.includes(envProvider ?? ''))
    return workRealProvider(pool, resolve, envProvider)
}

const staleSubmittingReasons = {
  telnyx: 'Telnyx 응답 확인 필요 (자동 재발송 없음)',
  popbill: '팝빌 응답 확인 필요 (자동 재발송 없음)',
  lguplus: 'LG U+ 응답 확인 필요 (자동 재발송 없음)',
}

async function reconcileStaleRealSubmitting(pool, providerName) {
  const reason = staleSubmittingReasons[providerName]
  if (!reason) return
  await tx(pool, async (db) => {
    const config = await settings(db)
    if (
      !config.enabled ||
      config.provider !== providerName ||
      !realSendAllowedFor(config)
    )
      return
    await db.query(
      `UPDATE fax_jobs SET status='UNKNOWN',reason=$1,updated_at=now()
 WHERE provider=$2 AND status='SUBMITTING' AND provider_id IS NULL
 AND updated_at<now()-interval '5 minutes'`,
      [reason, providerName],
    )
  })
}

export async function workTelnyx(pool, resolve) {
  return workRealProvider(pool, resolve, 'telnyx')
}

let lastAbandonStaleUnknownAt = 0

async function abandonStaleUnknownJobs(pool) {
  const now = Date.now()
  if (now - lastAbandonStaleUnknownAt < 60_000) return
  lastAbandonStaleUnknownAt = now

  await tx(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT * FROM fax_jobs WHERE status='UNKNOWN' AND completed_at IS NULL
 AND created_at<now()-interval '24 hours'
 ORDER BY updated_at
 LIMIT 20
 FOR UPDATE SKIP LOCKED`,
    )
    for (const job of rows) {
      const reason = GIVE_UP_UNKNOWN_REASON
      await db.query(
        `UPDATE fax_jobs SET status='FAILED',provider_status='RESULT_UNKNOWN',reason=$2,completed_at=now(),updated_at=now()
 WHERE id=$1 AND completed_at IS NULL`,
        [job.id, reason],
      )
      await syncClaimFaxStatusForRequest(db, job.request_id)
      await notifyFaxSendFailedIfNeeded(db, {
        ...job,
        status: 'FAILED',
        provider_status: 'RESULT_UNKNOWN',
        reason,
      })
    }
  })
}

const queuedReadySql = `(next_retry_at IS NULL OR next_retry_at<=now())`

export async function workRealProvider(pool, resolve, providerName) {
  await reconcileStaleRealSubmitting(pool, providerName)
  await abandonStaleUnknownJobs(pool)
  const adapter = providers.get(providerName)
  if (!adapter) return

  const pollLikePopbill = providerName === 'popbill' || providerName === 'lguplus'
  const pollClause = pollLikePopbill
    ? `(status IN ('ACCEPTED','SENDING','UNKNOWN') AND updated_at<now()-interval '2 minutes'
 AND NOT (status='UNKNOWN' AND created_at<now()-interval '24 hours'))`
    : `(status IN ('ACCEPTED','SENDING') AND updated_at<now()-interval '2 minutes')`

  const work = await tx(pool, async (db) => {
    const config = await settings(db, true)
    if (
      !config.enabled ||
      config.provider !== providerName ||
      !realSendAllowedFor(config)
    )
      return null
    const {
      rows: [job],
    } = await db.query(
      `SELECT * FROM fax_jobs WHERE provider=$1 AND completed_at IS NULL AND (
 ${pollClause}
 OR (status='QUEUED' AND ${queuedReadySql})
) ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [providerName],
    )
    if (!job) return null
    if (job.status !== 'QUEUED') {
      if (
        !job.provider_id &&
        !(pollLikePopbill && job.status === 'UNKNOWN')
      )
        return null
      return { kind: 'poll', jobId: job.id, snapshot: job }
    }
    const {
      rows: [claimed],
    } = await db.query(
      `UPDATE fax_jobs SET status='SUBMITTING',updated_at=now() WHERE id=$1 AND status='QUEUED' AND provider_id IS NULL RETURNING *`,
      [job.id],
    )
    if (!claimed) return null
    return { kind: 'send', job: claimed, config }
  })

  if (!work) return

  if (work.kind === 'poll') {
    const polled = await adapter.getFaxStatus(work.snapshot)
    await tx(pool, async (db) => {
      const {
        rows: [job],
      } = await db.query(
        `SELECT * FROM fax_jobs WHERE id=$1 AND completed_at IS NULL FOR UPDATE`,
        [work.jobId],
      )
      if (!job || finalStates.includes(job.status)) return
      if (polled.receiptNum && !job.provider_id) {
        await db.query(
          `UPDATE fax_jobs SET provider_id=$2,updated_at=now() WHERE id=$1 AND provider_id IS NULL`,
          [job.id, polled.receiptNum],
        )
        job.provider_id = polled.receiptNum
      }
      if (finalStates.includes(polled.status))
        await finish(db, job, polled, {
          providerStatus: polled.providerStatus,
        })
      else if (polled.status === 'SENDING' || polled.status === 'ACCEPTED')
        await db.query(
          `UPDATE fax_jobs SET status=$2,provider_status=COALESCE($3,provider_status),updated_at=now() WHERE id=$1 AND completed_at IS NULL`,
          [job.id, polled.status, polled.providerStatus ?? null],
        )
      else
        await db.query(
          `UPDATE fax_jobs SET provider_status=COALESCE($2,provider_status),updated_at=now() WHERE id=$1 AND completed_at IS NULL`,
          [job.id, polled.providerStatus ?? null],
        )
    })
    return
  }

  const { job: claimed, config } = work
  const bytes = await resolve(pool, claimed).catch(() => null)
  if (
    !bytes ||
    hash(bytes) !== claimed.file_hash ||
    config.blocked.includes(claimed.actor)
  ) {
    await tx(pool, async (db) => {
      const {
        rows: [job],
      } = await db.query(
        `SELECT * FROM fax_jobs WHERE id=$1 AND status='SUBMITTING' FOR UPDATE`,
        [claimed.id],
      )
      if (job) {
        await finish(db, job, {
          status: 'FAILED',
          sent: 0,
          reason: '권한 또는 최신 PDF 확인 필요',
        })
      }
    })
    return
  }

  try {
    const result = await adapter.sendFax({
      id: claimed.id,
      recipient: claimed.recipient,
      bytes,
    })
    await tx(pool, async (db) => {
      const {
        rows: [job],
      } = await db.query(
        `SELECT * FROM fax_jobs WHERE id=$1 AND status='SUBMITTING' FOR UPDATE`,
        [claimed.id],
      )
      if (!job) return
      const providerId = result.providerId
      if (
        providerId == null ||
        String(providerId).trim() === '' ||
        String(providerId) === 'undefined'
      ) {
        await db.query(
          `UPDATE fax_jobs SET status='UNKNOWN',reason=$2,updated_at=now() WHERE id=$1 AND status='SUBMITTING'`,
          [
            claimed.id,
            staleSubmittingReasons[providerName] ??
              staleSubmittingReasons.telnyx,
          ],
        )
        return
      }
      await db.query(
        `UPDATE fax_jobs SET provider_id=$2,status='ACCEPTED',provider_status=$3,updated_at=now() WHERE id=$1 AND status='SUBMITTING'`,
        [claimed.id, providerId, result.providerStatus ?? 'queued'],
      )
    })
  } catch (err) {
    await tx(pool, async (db) => {
      const {
        rows: [job],
      } = await db.query(
        `SELECT * FROM fax_jobs WHERE id=$1 AND status='SUBMITTING' FOR UPDATE`,
        [claimed.id],
      )
      if (!job) return
      if (err.faxHttpStatus >= 400 && err.faxHttpStatus < 500) {
        await finish(db, job, {
          status: 'FAILED',
          sent: 0,
          reason: err.message || '요청이 거부되었습니다.',
        })
        return
      }
      await db.query(
        `UPDATE fax_jobs SET status='UNKNOWN',reason=$2,updated_at=now() WHERE id=$1 AND status='SUBMITTING'`,
        [
          claimed.id,
          staleSubmittingReasons[providerName] ??
            staleSubmittingReasons.telnyx,
        ],
      )
    })
  }
}
