import { randomUUID } from 'node:crypto'
import { getCaseById } from '../insurance-claim/repository/insuranceClaimCaseRepo.js'
import { enrichCaseRequestsWithPdfStale } from '../insurance-claim/claimPdfStale.js'
import {
  autoRetryAllowedForProvider,
  isTransientFaxFailure,
  retryBackoffMinutes,
} from './faxTransient.js'
import { syncClaimFaxStatusForRequest } from './faxClaimStatusSync.js'

async function revisionStillCurrent(db, job) {
  const row = await getCaseById(db, job.ga_id, job.case_id, {
    clause: 'TRUE',
    params: [],
  })
  if (!row || row.gaId !== job.ga_id || row.customerId !== job.customer_id) {
    return false
  }
  const enriched = await enrichCaseRequestsWithPdfStale(db, row)
  const { current } = await import('./service.js')
  return current(enriched).some(
    (d) =>
      d.request === job.request_id &&
      d.revision === job.revision &&
      d.key === job.file_key,
  )
}

/**
 * @param {import('pg').PoolClient} db
 * @param {object} job finished FAILED job row
 * @param {{ transient?: boolean, providerStatus?: string | null, reason?: string | null }} result
 */
export async function scheduleAutoRetryIfNeeded(db, job, result) {
  if (String(job.status) !== 'FAILED') return false
  const autoRetry = Number(job.auto_retry ?? 0)
  if (!Number.isFinite(autoRetry) || autoRetry >= 2) return false
  if (
    !isTransientFaxFailure(job.provider, result, job) ||
    !autoRetryAllowedForProvider(job.provider)
  ) {
    return false
  }
  if (!(await revisionStillCurrent(db, job))) return false

  const nextCount = autoRetry + 1
  const minutes = retryBackoffMinutes(nextCount)
  const newId = randomUUID()
  await db.query(
    `INSERT INTO fax_jobs(
 id,batch,ga_id,actor,customer_id,case_id,request_id,company_id,company,revision,file_hash,file_key,pages,recipient,provider,scenario,unit,attempt,retry_of,auto_retry,next_retry_at)
 SELECT $1,batch,ga_id,actor,customer_id,case_id,request_id,company_id,company,revision,file_hash,file_key,pages,recipient,provider,scenario,unit,$2,$3,$4,now()+($5::text || ' minutes')::interval
 FROM fax_jobs WHERE id=$6
 ON CONFLICT DO NOTHING`,
    [newId, job.id, job.id, nextCount, String(minutes), job.id],
  )
  await syncClaimFaxStatusForRequest(db, job.request_id)
  return true
}