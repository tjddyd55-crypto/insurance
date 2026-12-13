import { claimPdfAttachmentFingerprint } from './claimPdfInputFingerprint.js'
import { computeSignedContentHash, resolveEffectiveRequestData } from './claimCaseService.js'
import { getActiveDocumentForCompany } from './repository/insuranceClaimCompanyRepo.js'

export function normalizeAttachmentIdList(attachments) {
  return [...new Set((attachments ?? []).map((a) => String(a?.id ?? '').trim()).filter(Boolean))].sort()
}

/**
 * @param {unknown[]} storedIds
 * @param {Array<{ id?: string }>} currentAttachments
 */
export function attachmentIdSetsEqual(storedIds, currentAttachments) {
  if (!Array.isArray(storedIds)) return false
  const a = [...storedIds].map((id) => String(id).trim()).filter(Boolean).sort()
  const b = normalizeAttachmentIdList(currentAttachments)
  if (a.length !== b.length) return false
  return a.every((id, index) => id === b[index])
}

function isRequestGeneratedForStale(request) {
  if (request?.generated === true) return true
  const status = String(request?.status ?? '')
  return status === 'generated' || status === 'downloaded' || status === 'fax_ready' || status === 'fax_sent'
}

/**
 * Pure comparison for unit tests.
 *
 * @param {object} input
 * @param {object} input.request
 * @param {Array<{ id?: string }>} input.caseAttachments
 * @param {string|null} input.currentContentHash
 */
export function isRequestPdfStalePure({ request, caseAttachments, currentContentHash }) {
  if (!isRequestGeneratedForStale(request)) return false

  const meta = request.generatedDocumentMetadata ?? {}
  const storedHash = meta.signedContentHash ?? request.signedContentHash ?? null

  if (storedHash && currentContentHash && storedHash !== currentContentHash) {
    return true
  }

  if (meta.attachmentFingerprint && meta.attachmentFingerprint !== claimPdfAttachmentFingerprint(caseAttachments)) return true
  if (meta.signatureFingerprint && request.pdfSignatureFingerprint && meta.signatureFingerprint !== request.pdfSignatureFingerprint) return true
  if (!meta.signatureFingerprint && request.pdfLatestSignatureMs > (Date.parse(meta.generatedAt) || 0)) return true
  if (!meta.attachmentFingerprint) {
    const oldOrder = meta.attachmentsSnapshot?.map(item => String(item.id)) ?? meta.attachmentIds?.map(String)
    const currentOrder = (caseAttachments ?? []).map(item => String(item.id))
    if (oldOrder && (oldOrder.length !== currentOrder.length || oldOrder.some((id, index) => id !== currentOrder[index]))) return true
    if ((caseAttachments ?? []).some(item => Number(item.rotation ?? 0) !== 0)) return true
  }
  if (Array.isArray(meta.attachmentIds)) {
    return !attachmentIdSetsEqual(meta.attachmentIds, caseAttachments)
  }

  return false
}

export async function documentIdsForCompany(pool, companyId) {
  const claim = await getActiveDocumentForCompany(pool, companyId, 'claim_form')
  const consent = await getActiveDocumentForCompany(pool, companyId, 'consent_form')
  const ids = []
  if (claim?.id) ids.push(claim.id)
  if (consent?.id) ids.push(consent.id)
  return ids
}

/**
 * @param {import('pg').Pool} pool
 * @param {object} caseRow
 */
export async function enrichCaseRequestsWithPdfStale(pool, caseRow) {
  if (!caseRow?.requests?.length) return caseRow

  const caseCommon = caseRow.commonData ?? {}
  const attachments = caseRow.attachments ?? []

  const requests = []
  for (const request of caseRow.requests) {
    let currentContentHash = null
    if (isRequestGeneratedForStale(request)) {
      const effective = resolveEffectiveRequestData(caseCommon, request.companyOverrides ?? {})
      const documentIds = await documentIdsForCompany(pool, request.insuranceCompanyId)
      currentContentHash = computeSignedContentHash(effective, request.insuranceCompanyId, documentIds)
    }
    requests.push({
      ...request,
      pdfSignatureFingerprint: undefined,
      pdfLatestSignatureMs: undefined,
      pdfStale: isRequestPdfStalePure({
        request,
        caseAttachments: attachments,
        currentContentHash,
      }),
    })
  }

  return { ...caseRow, requests }
}