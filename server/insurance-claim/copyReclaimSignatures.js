import { loadRequestSignatureContext } from './claimSignatureContext.js'
import { assertPngSignatureBytes, assertSignatureStorageKeyForRequest } from './claimSignatureUtils.js'
import { signatureDataKeyForRole } from './claimSignerRoles.js'
import {
  buildClaimRequestSignatureStorageKey,
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
} from './storage/claimRequestAttachmentStorage.js'
import { updateRequestSignatureData } from './repository/insuranceClaimRequestRepo.js'

export function reclaimSignatureRoles(sourceContext, targetContext) {
  if (!sourceContext.documentsReady || !targetContext.documentsReady ||
      sourceContext.documentRevision !== targetContext.documentRevision) return []
  return targetContext.requiredSigners.filter(target => sourceContext.requiredSigners.some(source =>
    source.role === target.role && source.state === 'signed' && source.personName === target.personName &&
    source.signedBy === target.signedBy && !target.missingSigner
  )).map(signer => signer.role)
}

export async function copyReclaimSignatures({
  pool, sourceCase, sourceRequest, targetCase, targetRequest, scope, jwtSecret,
}) {
  if (!sourceRequest || sourceRequest.insuranceCompanyId !== targetRequest.insuranceCompanyId ||
      sourceRequest.customerId !== targetRequest.customerId ||
      !['generated', 'downloaded'].includes(sourceRequest.status)) return
  if (!sourceRequest.createdBy || !targetRequest.createdBy) return

  const [source, target] = await Promise.all([
    loadRequestSignatureContext(pool, sourceCase, sourceRequest, jwtSecret),
    loadRequestSignatureContext(pool, targetCase, targetRequest, jwtSecret),
  ])
  const signatureData = {}
  for (const role of reclaimSignatureRoles(source, target)) {
    const key = signatureDataKeyForRole(role)
    const original = sourceRequest.signatureData?.[key]
    // Old records must still have proof that their generated template remains current.
    if (!original?.documentRevision && sourceRequest.pdfStale !== false) continue
    const { storageKey: sourceKey, inlinePngBase64, ...metadata } = original
    let png
    if (sourceKey && assertSignatureStorageKeyForRequest(sourceKey, sourceRequest.createdBy, sourceRequest.id).ok) {
      try {
        png = await getClaimRequestAttachmentObject(sourceKey)
      } catch (error) {
        if (!['NoSuchKey', 'NotFound'].includes(error?.name) && error?.$metadata?.httpStatusCode !== 404) throw error
        continue
      }
    } else if (inlinePngBase64) {
      png = Buffer.from(inlinePngBase64, 'base64')
    }
    if (!assertPngSignatureBytes(png).ok) continue
    const storageKey = buildClaimRequestSignatureStorageKey(targetRequest.createdBy, targetRequest.id, role, 'signature.png')
    await putClaimRequestAttachmentObject(storageKey, png, 'image/png')
    signatureData[key] = {
      ...metadata,
      storageKey,
      contentHash: target.contentHash,
      documentRevision: target.documentRevision,
      copiedFromRequestId: sourceRequest.id,
    }
  }
  if (Object.keys(signatureData).length) {
    await updateRequestSignatureData(pool, targetCase.gaId, targetRequest.id, signatureData, target.contentHash, scope, { merge: true })
  }
}
