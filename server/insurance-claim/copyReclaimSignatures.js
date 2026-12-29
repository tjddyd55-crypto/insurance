import { loadRequestSignatureContext } from './claimSignatureContext.js'
import {
  assertPngSignatureBytes,
  loadSignaturePngForRequest,
} from './claimSignatureUtils.js'
import { isClaimRequestEditable } from './claimEditPolicy.js'
import { signatureDataKeyForRole } from './claimSignerRoles.js'
import { getCaseById } from './repository/insuranceClaimCaseRepo.js'
import {
  buildClaimRequestSignatureStorageKey,
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
} from './storage/claimRequestAttachmentStorage.js'
import {
  getById,
  listByCaseId,
  listSoftDeletedRequestsByCaseId,
  updateRequestSignatureData,
} from './repository/insuranceClaimRequestRepo.js'

/** 테스트에서 storage·DB 의존성을 대체할 때만 사용 */
export const reclaimSignatureRuntime = {
  loadRequestSignatureContext,
  loadSignaturePngForRequest,
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
  buildClaimRequestSignatureStorageKey,
  updateRequestSignatureData,
  listByCaseId,
  listSoftDeletedRequestsByCaseId,
  getCaseById,
  getById,
}

export function reclaimSignerIdentityMatches(sourceSigner, targetSigner) {
  return (
    sourceSigner.role === targetSigner.role &&
    !targetSigner.missingSigner &&
    sourceSigner.state === 'signed' &&
    String(sourceSigner.personName ?? '').trim() === String(targetSigner.personName ?? '').trim() &&
    (sourceSigner.signedBy ?? sourceSigner.role) === (targetSigner.signedBy ?? targetSigner.role)
  )
}

/** 재청구: 문서 revision 이 달라도 동일 서명자면 복사·유지 대상 */
export function reclaimSignatureRoles(sourceContext, targetContext) {
  if (!targetContext.documentsReady) return []
  return targetContext.requiredSigners
    .filter((target) =>
      sourceContext.requiredSigners.some((source) => reclaimSignerIdentityMatches(source, target)),
    )
    .map((signer) => signer.role)
}

export function reclaimSignatureCopyBlocked(existingMeta) {
  if (!existingMeta) return false
  if (existingMeta.signatureClearedAt) return true
  return false
}

export function signerMetaMatchesRequired(meta, signer) {
  const personName = String(signer.personName ?? '').trim()
  if (!personName || signer.missingSigner) return false
  const metaName = String(meta?.signerName ?? '').trim()
  if (metaName && metaName !== personName) return false
  return Boolean(meta?.storageKey || meta?.inlinePngBase64)
}

function signerDisplayName(sourceContext, role) {
  const found = sourceContext.requiredSigners.find((item) => item.role === role)
  return found?.personName ? String(found.personName).trim() : ''
}

async function copyRoleSignatureToTarget({
  pool,
  sourceCase,
  sourceRequest,
  targetCase,
  targetRequest,
  role,
  target,
  sourceContext,
  scope,
}) {
  const key = signatureDataKeyForRole(role)
  const original = sourceRequest.signatureData?.[key]
  const hasStoredImage = Boolean(original?.storageKey || original?.inlinePngBase64)
  if (!original || !hasStoredImage) return false
  if (!original.documentRevision && sourceRequest.pdfStale !== false && !original.storageKey) return false

  const png = await reclaimSignatureRuntime.loadSignaturePngForRequest({
    original,
    request: sourceRequest,
    getObject: reclaimSignatureRuntime.getClaimRequestAttachmentObject,
  })
  if (!assertPngSignatureBytes(png).ok) return false

  const { storageKey: _sourceKey, inlinePngBase64: _inline, ...metadata } = original
  if (!targetRequest.createdBy) return false
  const storageKey = reclaimSignatureRuntime.buildClaimRequestSignatureStorageKey(
    targetRequest.createdBy,
    targetRequest.id,
    role,
    'signature.png',
  )
  await reclaimSignatureRuntime.putClaimRequestAttachmentObject(storageKey, png, 'image/png')
  const signerName =
    String(metadata.signerName ?? '').trim() || signerDisplayName(sourceContext, role)
  await reclaimSignatureRuntime.updateRequestSignatureData(
    pool,
    targetCase.gaId,
    targetRequest.id,
    {
      [key]: {
        ...metadata,
        ...(signerName ? { signerName } : {}),
        storageKey,
        contentHash: target.contentHash,
        documentRevision: target.documentRevision,
        copiedFromRequestId: sourceRequest.id,
      },
    },
    target.contentHash,
    scope,
    { merge: true },
  )
  return true
}

export async function copyReclaimSignatures({
  pool,
  sourceCase,
  sourceRequest,
  targetCase,
  targetRequest,
  scope,
  jwtSecret,
}) {
  if (!sourceRequest || sourceRequest.customerId !== targetRequest.customerId) return
  if (!targetRequest.createdBy) return
  if (!isClaimRequestEditable(targetRequest)) return

  const [sourceContext, target] = await Promise.all([
    reclaimSignatureRuntime.loadRequestSignatureContext(pool, sourceCase, sourceRequest, jwtSecret),
    reclaimSignatureRuntime.loadRequestSignatureContext(pool, targetCase, targetRequest, jwtSecret),
  ])

  for (const role of reclaimSignatureRoles(sourceContext, target)) {
    const key = signatureDataKeyForRole(role)
    const existing = targetRequest.signatureData?.[key]
    if (reclaimSignatureCopyBlocked(existing)) continue
    if (existing?.storageKey || existing?.inlinePngBase64) continue
    await copyRoleSignatureToTarget({
      pool,
      sourceCase,
      sourceRequest,
      targetCase,
      targetRequest,
      role,
      target,
      sourceContext,
      scope,
    })
  }
}

export async function refreshReclaimSignatureMetadataForRequest({
  pool,
  caseRow,
  request,
  scope,
  jwtSecret,
}) {
  if (caseRow.entryType !== 'reclaim') return
  if (!isClaimRequestEditable(request)) return
  const ctx = await reclaimSignatureRuntime.loadRequestSignatureContext(pool, caseRow, request, jwtSecret)
  if (!ctx.documentsReady) return

  const base = { ...(request.signatureData ?? {}) }
  const next = { ...base }
  let changed = false

  for (const signer of ctx.requiredSigners) {
    const key = signatureDataKeyForRole(signer.role)
    const meta = base[key]
    if (!meta) continue
    if (meta.signatureClearedAt) {
      continue
    }
    const hasImage = Boolean(meta.storageKey || meta.inlinePngBase64)
    if (!hasImage || signer.missingSigner) {
      delete next[key]
      changed = true
      continue
    }
    const personName = String(signer.personName ?? '').trim()
    const metaName = String(meta.signerName ?? '').trim()
    if (metaName && personName && metaName !== personName) {
      delete next[key]
      changed = true
      continue
    }
    const updatedMeta = {
      ...meta,
      ...(personName && !metaName ? { signerName: personName } : {}),
      contentHash: ctx.contentHash,
      documentRevision: ctx.documentRevision,
    }
    if (
      updatedMeta.contentHash !== meta.contentHash ||
      updatedMeta.documentRevision !== meta.documentRevision ||
      updatedMeta.signerName !== meta.signerName
    ) {
      next[key] = updatedMeta
      changed = true
    }
  }

  if (!changed) return
  await reclaimSignatureRuntime.updateRequestSignatureData(pool, caseRow.gaId, request.id, next, ctx.contentHash, scope)
}

async function loadReclaimExternalSignatureSources(pool, caseRow, requestScope, caseScope) {
  const sources = []
  const gaId = caseRow.gaId

  if (caseRow.sourceCaseId) {
    const sourceCase = await reclaimSignatureRuntime.getCaseById(pool, gaId, caseRow.sourceCaseId, caseScope)
    if (sourceCase) {
      if (caseRow.sourceRequestId) {
        const request = await reclaimSignatureRuntime.getById(pool, gaId, caseRow.sourceRequestId, requestScope)
        if (request) sources.push({ sourceCase, sourceRequest: request })
      } else {
        const requests = await reclaimSignatureRuntime.listByCaseId(pool, gaId, caseRow.sourceCaseId, requestScope)
        for (const sourceRequest of requests) {
          sources.push({ sourceCase, sourceRequest })
        }
      }
    }
  } else if (caseRow.sourceRequestId) {
    const sourceRequest = await reclaimSignatureRuntime.getById(pool, gaId, caseRow.sourceRequestId, requestScope)
    if (sourceRequest) {
      const sourceCase = sourceRequest.caseId
        ? await reclaimSignatureRuntime.getCaseById(pool, gaId, sourceRequest.caseId, caseScope)
        : null
      sources.push({
        sourceCase: sourceCase ?? { ...caseRow, commonData: caseRow.commonData },
        sourceRequest,
      })
    }
  }

  return sources
}

export async function copyReclaimSignaturesFromCaseSiblings({
  pool,
  caseRow,
  targetRequest,
  scope,
  caseScope,
  jwtSecret,
  allRequests,
  softDeletedRequests,
  externalSources,
}) {
  if (caseRow.entryType !== 'reclaim') return
  if (!isClaimRequestEditable(targetRequest)) return
  const requestScope = scope
  const resolvedCaseScope = caseScope ?? scope
  const siblings = allRequests ?? (await reclaimSignatureRuntime.listByCaseId(pool, caseRow.gaId, caseRow.id, requestScope))
  const deleted =
    softDeletedRequests ??
    (await reclaimSignatureRuntime.listSoftDeletedRequestsByCaseId(pool, caseRow.gaId, caseRow.id, requestScope))
  const externals =
    externalSources ??
    (await loadReclaimExternalSignatureSources(pool, caseRow, requestScope, resolvedCaseScope))

  const targetCtx = await reclaimSignatureRuntime.loadRequestSignatureContext(pool, caseRow, targetRequest, jwtSecret)
  if (!targetCtx.documentsReady) return

  const candidateSources = [
    ...siblings.filter((request) => request.id !== targetRequest.id).map((sourceRequest) => ({
      sourceCase: caseRow,
      sourceRequest,
    })),
    ...deleted.map((sourceRequest) => ({ sourceCase: caseRow, sourceRequest })),
    ...externals,
  ]

  for (const role of targetCtx.requiredSigners.map((s) => s.role)) {
    const key = signatureDataKeyForRole(role)
    const existing = targetRequest.signatureData?.[key]
    if (reclaimSignatureCopyBlocked(existing)) continue
    if (existing?.storageKey || existing?.inlinePngBase64) continue

    for (const { sourceCase, sourceRequest } of candidateSources) {
      if (sourceRequest.id === targetRequest.id) continue
      const sourceCtx = await reclaimSignatureRuntime.loadRequestSignatureContext(pool, sourceCase, sourceRequest, jwtSecret)
      if (!reclaimSignatureRoles(sourceCtx, targetCtx).includes(role)) continue
      const copied = await copyRoleSignatureToTarget({
        pool,
        sourceCase,
        sourceRequest,
        targetCase: caseRow,
        targetRequest,
        role,
        target: targetCtx,
        sourceContext: sourceCtx,
        scope,
      })
      if (copied) break
    }
  }
}

export async function syncReclaimCaseSignatures(pool, caseRow, requestScope, jwtSecret, caseScope = requestScope) {
  if (caseRow.entryType !== 'reclaim') return
  const softDeleted = await reclaimSignatureRuntime.listSoftDeletedRequestsByCaseId(
    pool,
    caseRow.gaId,
    caseRow.id,
    requestScope,
  )
  const externalSources = await loadReclaimExternalSignatureSources(pool, caseRow, requestScope, caseScope)
  let requests = await reclaimSignatureRuntime.listByCaseId(pool, caseRow.gaId, caseRow.id, requestScope)
  for (const request of requests) {
    await copyReclaimSignaturesFromCaseSiblings({
      pool,
      caseRow,
      targetRequest: request,
      scope: requestScope,
      caseScope,
      jwtSecret,
      allRequests: requests,
      softDeletedRequests: softDeleted,
      externalSources,
    })
  }
  requests = await reclaimSignatureRuntime.listByCaseId(pool, caseRow.gaId, caseRow.id, requestScope)
  for (const request of requests) {
    try {
      await refreshReclaimSignatureMetadataForRequest({
        pool,
        caseRow,
        request,
        scope: requestScope,
        jwtSecret,
      })
    } catch (error) {
      if (error?.code === 'CLAIM_REQUEST_LOCKED') continue
      throw error
    }
  }
}