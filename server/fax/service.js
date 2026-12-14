import {
  sanitizeInsuranceStorageUserId,
  INSURANCE_CLAIM_REQUEST_CATEGORY,
} from '../storage/insuranceStorageKeys.js'
import { buildClaimCaseScopeWhere } from '../insurance-claim/claimRequestAccessScope.js'
import { randomUUID, createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { getCaseById } from '../insurance-claim/repository/insuranceClaimCaseRepo.js'
import { enrichCaseRequestsWithPdfStale } from '../insurance-claim/claimPdfStale.js'
import {
  getClaimDocumentObject,
  isGeneratedClaimDocumentKey,
} from '../insurance-claim/storage/claimDocumentStorage.js'
import { number, finalStates, providers, mockAllowed } from './provider.js'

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
    ...rows[0]?.config,
  }
}
export async function enqueue(db, row, actor, items, config, load = read) {
  check(
    Array.isArray(items) &&
      items.length > 0 &&
      items.length <= row.requests.length,
    '대상을 확인해 주세요.',
    400,
  )
  const batch = randomUUID(),
    docs = current(row)
  let requested = 0
  for (const item of items) {
    const doc = docs.find(
      (d) => d.request === item?.request && d.revision === item.revision,
    )
    check(doc, '최신 통합 PDF를 다시 확인해 주세요.')
    const recipient = number(item.recipient)
    check(recipient, '팩스번호를 확인해 주세요.', 400)
    const {
      rows: [last],
    } = await db.query(
      'SELECT id,status FROM fax_jobs WHERE request_id=$1 AND revision=$2 ORDER BY created_at DESC LIMIT 1',
      [doc.request, doc.revision],
    )
    check(
      !last
        ? !item.previous
        : finalStates.includes(last.status) &&
            item.previous === last.id &&
            item.resend === true,
      '중복 요청이거나 재발송 확인이 필요합니다.',
    )
    const bytes = await load(doc)
    requested += doc.pages
    await db.query(
      `INSERT INTO fax_jobs(id,batch,ga_id,actor,customer_id,case_id,request_id,company_id,company,revision,file_hash,file_key,pages,recipient,provider,scenario,unit,attempt)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        randomUUID(),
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
export async function finish(db, job, result) {
  const status = providers.get(job.provider).normalizeStatus(result.status)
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
  const changed = await db.query(
    `UPDATE fax_jobs SET status=$2,sent=$3,reason=$4,updated_at=now(),completed_at=CASE WHEN $5 THEN now() END WHERE id=$1 AND completed_at IS NULL RETURNING id`,
    [job.id, status, result.sent, result.reason ?? null, terminal],
  )
  if (terminal && changed.rows.length)
    await db.query(
      `INSERT INTO fax_ledger(job,sent,billable,estimated) VALUES($1,$2,0,$3) ON CONFLICT DO NOTHING`,
      [
        job.id,
        result.sent,
        providers.get(job.provider).estimateCost(result.sent, job.unit),
      ],
    )
}
export async function work(
  pool,
  resolve = async (db, job) => {
    const row = await getCaseById(
      db,
      job.ga_id,
      job.case_id,
      buildClaimCaseScopeWhere({ user: { id: job.actor, gaId: job.ga_id } }),
    )
    if (
      !row ||
      row.createdBy !== job.actor ||
      row.customerId !== job.customer_id
    )
      return null
    const doc = current(await enrichCaseRequestsWithPdfStale(db, row)).find(
      (d) =>
        d.request === job.request_id &&
        d.companyId === job.company_id &&
        d.revision === job.revision,
    )
    return doc ? read(doc) : null
  },
) {
  if (!mockAllowed()) return
  return tx(pool, async (db) => {
    const config = await settings(db, true)
    if (!config.enabled || config.provider !== 'mock') return
    const {
      rows: [job],
    } = await db.query(
      `SELECT * FROM fax_jobs WHERE provider='mock' AND completed_at IS NULL AND
 (status='QUEUED' OR updated_at<now()-interval '2 seconds') AND
 (status!='QUEUED' OR (SELECT count(*) FROM fax_jobs WHERE provider_id IS NOT NULL AND updated_at>now()-interval '1 minute')<$1)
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
    // Only the local simulator runs inside this transaction. No network side effects.
    const result = await adapter.sendFax({ ...job, bytes })
    await db.query(
      "UPDATE fax_jobs SET provider_id=$2,status='ACCEPTED',updated_at=now() WHERE id=$1",
      [job.id, result.providerId],
    )
  })
}
