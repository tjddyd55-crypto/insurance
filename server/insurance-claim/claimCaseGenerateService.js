import { loadOwnedCustomerAppFile } from './claimAttachedSource.js'
import { editableCaseSql } from './claimEditPolicy.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'
import { generateClaimRequestDocuments } from './claimRequestDocumentGeneration.js'
import { listByCaseId, markRequestGeneratedWithMeta } from './repository/insuranceClaimRequestRepo.js'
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
    _caseCreatedAt: caseRow.createdAt,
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
  const prepared = []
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
          const row = await loadOwnedCustomerAppFile(
            pool, gaId, userId, customerId, Number(item.customerFileId),
            item.customerClaimRequestId ?? caseRow.customerClaimRequestId,
          )
          if (!row) return null
          return readInsuranceClaimDownloadBuffer({
            storageKey: row.storage_key,
            source: 'customer_app_attachment',
            agentId: userId,
            customerId: Number(row.customer_id),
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
    prepared.push({ request, metadata: result.metadata })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const currentCase = await client.query(`
      SELECT k.id FROM insurance_claim_cases k
      WHERE k.id = $1 AND k.ga_id = $2 AND k.deleted_at IS NULL
        AND k.common_data = CAST($3 AS jsonb) AND k.attachments = CAST($4 AS jsonb)
        AND (${editableCaseSql})
      FOR UPDATE
    `, [caseRow.id, gaId, JSON.stringify(caseRow.commonData ?? {}), JSON.stringify(caseRow.attachments ?? [])])
    if (!currentCase.rows.length) {
      await client.query('ROLLBACK')
      return { ok: false, httpStatus: 409, message: '청구 정보 또는 첨부자료가 변경되었습니다. 최신 내용으로 다시 생성해 주세요.' }
    }
    for (const { request, metadata } of prepared) {
      const saved = await markRequestGeneratedWithMeta(
        client, gaId, request.id, metadata, metadata.signedContentHash, scope,
        ['generated', 'downloaded'].includes(request.status) ? request.generatedDocumentMetadata : null, request,
      )
      if (!saved) {
        await client.query('ROLLBACK')
        return { ok: false, httpStatus: 409, message: '청구 상태가 변경되었습니다. 화면을 새로고침해 주세요.' }
      }
      updated.push(saved)
    }

    const allInCase = await listByCaseId(client, gaId, caseRow.id, scope)
    if (allInCase.every(request => ['generated', 'downloaded'].includes(request.status))) {
      await updateCaseStatus(client, gaId, caseRow.id, 'generated', caseScope)
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  return { ok: true, requests: updated }
}