import { loadRequestSignatureContext } from './claimSignatureContext.js'
import {
  assertPngSignatureBytes,
  loadSignaturePngForRequest,
} from './claimSignatureUtils.js'
import { signatureDataKeyForRole } from './claimSignerRoles.js'
import {
  buildClaimRequestSignatureStorageKey,
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
} from './storage/claimRequestAttachmentStorage.js'
import { listByCaseId, updateRequestSignatureData } from './repository/insuranceClaimRequestRepo.js'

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

function signerMetaMatchesRequired(meta, signer) {
  const metaName = String(meta?.signerName ?? '').trim()
  const personName = String(signer.personName ?? '').trim()
  return metaName && personName && metaName === personName
}

async function copyRoleSignatureToTarget({
  pool,
  sourceCase,
  sourceRequest,
  targetCase,
  targetRequest,
  role,
  target,
  scope,
  jwtSecret,
}) {
  const key = signatureDataKeyForRole(role)
  const original = sourceRequest.signatureData?.[key]
  const hasStoredImage = Boolean(original?.storageKey || original?.inlinePngBase64)
  if (!original || !hasStoredImage) return false
  if (!original.documentRevision && sourceRequest.pdfStale !== false && !original.storageKey) return false

  const png = await loadSignaturePngForRequest({
    original,
    request: sourceRequest,
    getObject: getClaimRequestAttachmentObject,
  })
  if (!assertPngSignatureBytes(png).ok) return false

  const { storageKey: _sourceKey, inlinePngBase64: _inline, ...metadata } = original
  if (!targetRequest.createdBy) return false
  const storageKey = buildClaimRequestSignatureStorageKey(
    targetRequest.createdBy,
    targetRequest.id,
    role,
    'signature.png',
  )
  await putClaimRequestAttachmentObject(storageKey, png, 'image/png')
  await updateRequestSignatureData(
    pool,
    targetCase.gaId,
    targetRequest.id,
    {
      [key]: {
        ...metadata,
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

  const [source, target] = await Promise.all([
    loadRequestSignatureContext(pool, sourceCase, sourceRequest, jwtSecret),
    loadRequestSignatureContext(pool, targetCase, targetRequest, jwtSecret),
  ])

  for (const role of reclaimSignatureRoles(source, target)) {
    await copyRoleSignatureToTarget({
      pool,
      sourceCase,
      sourceRequest,
      targetCase,
      targetRequest,
      role,
      target,
      scope,
      jwtSecret,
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
  const ctx = await loadRequestSignatureContext(pool, caseRow, request, jwtSecret)
  if (!ctx.documentsReady) return

  const base = { ...(request.signatureData ?? {}) }
  const next = { ...base }
  let changed = false

  for (const signer of ctx.requiredSigners) {
    const key = signatureDataKeyForRole(signer.role)
    const meta = base[key]
    if (!meta) continue
    const hasImage = Boolean(meta.storageKey || meta.inlinePngBase64)
    if (!hasImage || signer.missingSigner) {
      delete next[key]
      changed = true
      continue
    }
    if (!signerMetaMatchesRequired(meta, signer)) {
      delete next[key]
      changed = true
      continue
    }
    const updatedMeta = {
      ...meta,
      contentHash: ctx.contentHash,
      documentRevision: ctx.documentRevision,
    }
    if (
      updatedMeta.contentHash !== meta.contentHash ||
      updatedMeta.documentRevision !== meta.documentRevision
    ) {
      next[key] = updatedMeta
      changed = true
    }
  }

  if (!changed) return
  await updateRequestSignatureData(pool, caseRow.gaId, request.id, next, ctx.contentHash, scope)
}

export async function copyReclaimSignaturesFromCaseSiblings({
  pool,
  caseRow,
  targetRequest,
  scope,
  jwtSecret,
  allRequests,
}) {
  if (caseRow.entryType !== 'reclaim') return
  const siblings = allRequests ?? (await listByCaseId(pool, caseRow.gaId, caseRow.id, scope))
  const targetCtx = await loadRequestSignatureContext(pool, caseRow, targetRequest, jwtSecret)
  if (!targetCtx.documentsReady) return

  for (const role of targetCtx.requiredSigners.map((s) => s.role)) {
    const key = signatureDataKeyForRole(role)
    const existing = targetRequest.signatureData?.[key]
    if (existing?.storageKey || existing?.inlinePngBase64) continue

    for (const sourceRequest of siblings) {
      if (sourceRequest.id === targetRequest.id) continue
      const sourceCtx = await loadRequestSignatureContext(pool, caseRow, sourceRequest, jwtSecret)
      if (!reclaimSignatureRoles(sourceCtx, targetCtx).includes(role)) continue
      const copied = await copyRoleSignatureToTarget({
        pool,
        sourceCase: caseRow,
        sourceRequest,
        targetCase: caseRow,
        targetRequest,
        role,
        target: targetCtx,
        scope,
        jwtSecret,
      })
      if (copied) {
        targetRequest = { ...targetRequest, signatureData: { ...(targetRequest.signatureData ?? {}) } }
        break
      }
    }
  }
}

export async function syncReclaimCaseSignatures(pool, caseRow, scope, jwtSecret) {
  if (caseRow.entryType !== 'reclaim') return
  let requests = await listByCaseId(pool, caseRow.gaId, caseRow.id, scope)
  for (const request of requests) {
    await copyReclaimSignaturesFromCaseSiblings({
      pool,
      caseRow,
      targetRequest: request,
      scope,
      jwtSecret,
      allRequests: requests,
    })
  }
  requests = await listByCaseId(pool, caseRow.gaId, caseRow.id, scope)
  for (const request of requests) {
    await refreshReclaimSignatureMetadataForRequest({
      pool,
      caseRow,
      request,
      scope,
      jwtSecret,
    })
  }
}