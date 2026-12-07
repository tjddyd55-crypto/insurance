import { resolveEffectiveRequestData } from './claimCaseService.js'
import { generateClaimRequestDocuments } from './claimRequestDocumentGeneration.js'
import { markRequestGeneratedWithMeta } from './repository/insuranceClaimRequestRepo.js'
import { updateCaseStatus } from './repository/insuranceClaimCaseRepo.js'
import { getClaimRequestAttachmentObject } from './storage/claimRequestAttachmentStorage.js'
import { readInsuranceClaimDownloadBuffer } from './readInsuranceClaimDownloadBuffer.js'

/**
 * @param {object} caseRow
 * @param {object} request
 */
export function buildStampRequestFromCase(caseRow, request) {
  const effective = resolveEffectiveRequestData(caseRow.commonData ?? {}, request.companyOverrides ?? {})
  return {
    ...request,
    insuredSnapshot: effective.insuredSnapshot,
    contractorSnapshot: effective.contractorSnapshot,
    contractorSameAsInsured: effective.contractorSameAsInsured,
    claimData: effective.claimData,
    paymentData: effective.paymentData,
    guardianSnapshot: effective.guardianSnapshot,
    guardian2Snapshot: effective.guardian2Snapshot ?? null,
    beneficiarySnapshot: effective.beneficiarySnapshot,
    signatureData: request.signatureData ?? {},
    _caseCommon: caseRow.commonData ?? {},
  }
}

function nextGeneration(request) {
  const prev = Number(request.generatedDocumentMetadata?.generation ?? 0)
  return prev > 0 ? prev + 1 : 1
}

/**
 * @param {object} input
 */
export async function generateCaseRequests(input) {
  const {
    pool,
    gaId,
    caseRow,
    requests,
    storageUserId,
    userId,
    scope,
    caseScope,
    customerId,
  } = input

  /** @type {object[]} */
  const updated = []
  for (const request of requests) {
    const stampRequest = buildStampRequestFromCase(caseRow, request)
    const generation = nextGeneration(request)
    const result = await generateClaimRequestDocuments({
      pool,
      request: stampRequest,
      storageUserId,
      generation,
      caseAttachments: caseRow.attachments ?? [],
      readCaseAttachment: async (item) => {
        if (item.source === 'customer_app') {
          const { rows } = await pool.query(
            `SELECT storage_key, file_name, request_id FROM customer_claim_request_files WHERE id = $1 AND customer_id = $2 LIMIT 1`,
            [item.customerFileId, customerId],
          )
          const row = rows[0]
          if (!row) return null
          return readInsuranceClaimDownloadBuffer({
            storageKey: row.storage_key,
            source: 'customer_app_attachment',
            agentId: userId,
            customerId,
            requestId: row.request_id,
            fileName: row.file_name,
          })
        }
        if (item.storageKey) {
          return getClaimRequestAttachmentObject(String(item.storageKey))
        }
        return null
      },
    })
    if (!result.ok) {
      return result
    }
    const saved = await markRequestGeneratedWithMeta(
      pool,
      gaId,
      request.id,
      result.metadata,
      result.metadata.signedContentHash,
      scope,
    )
    if (!saved) {
      return { ok: false, httpStatus: 404, message: '청구 요청을 찾을 수 없습니다.' }
    }
    updated.push(saved)
  }

  const allInCase = await import('./repository/insuranceClaimRequestRepo.js').then((m) =>
    m.listByCaseId(pool, gaId, caseRow.id, scope),
  )
  const allGenerated = allInCase.every((r) => ['generated', 'downloaded'].includes(r.status))
  if (allGenerated) {
    await updateCaseStatus(pool, gaId, caseRow.id, 'generated', caseScope)
  }

  return { ok: true, requests: updated }
}