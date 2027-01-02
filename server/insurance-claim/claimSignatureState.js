import { createHash } from 'node:crypto'
import {
  computeSignedContentHash,
} from './claimCaseService.js'
import {
  requiredSignersForRequest,
  signatureDataKeyForRole,
} from './claimSignerRoles.js'

/**
 * @param {object} common
 * @param {object} overrides
 * @param {object} effectiveData
 * @param {object[]} claimFields
 * @param {object[]} consentFields
 * @param {object} signatureData
 * @param {string|null} currentContentHash
 */
export function buildSignatureStatusForRequest(
  common,
  overrides,
  effectiveData,
  claimFields,
  consentFields,
  signatureData,
  currentContentHash,
  documentRevision,
  legacy = false,
) {
  const required = requiredSignersForRequest(
    common,
    overrides,
    effectiveData,
    claimFields,
    consentFields,
    { legacy },
  )
  return required.map(({ role, label, personName, signedBy, missingSigner, unifiedWithRole }) => {
    const key = signatureDataKeyForRole(role)
    let meta = signatureData?.[key] ?? null
    if ((!meta || !String(meta?.storageKey ?? meta?.inlinePngBase64 ?? '').trim()) && unifiedWithRole) {
      meta = signatureData?.[signatureDataKeyForRole(unifiedWithRole)] ?? meta
    }
    const storageKey = String(meta?.storageKey ?? (meta?.inlinePngBase64 ? 'inline' : '')).trim()
    let state = 'missing'
    if (missingSigner) {
      state = 'missing'
    } else if (storageKey) {
      const hash = String(meta?.contentHash ?? '').trim()
      if ((currentContentHash && hash !== currentContentHash) ||
        (documentRevision && meta?.documentRevision && meta.documentRevision !== documentRevision)) {
        state = 'stale'
      } else {
        state = 'signed'
      }
    }
    return {
      role,
      label,
      personName,
      state,
      method: meta?.method ?? null,
      ...(signedBy ? { signedBy } : {}),
      ...(missingSigner ? { missingSigner: true } : {}),
      ...(unifiedWithRole ? { unifiedWithRole } : {}),
    }
  })
}

/**
 * @returns {{ ok: true } | { ok: false, code: string, message: string, roles?: string[] }}
 */
export function validateSignaturesForGenerate(
  common,
  overrides,
  effectiveData,
  claimFields,
  consentFields,
  signatureData,
  companyId,
  documentIds,
  documentRevision,
  legacy = false,
) {
  const contentHash = computeSignedContentHash(effectiveData, companyId, documentIds)
  const status = buildSignatureStatusForRequest(
    common,
    overrides,
    effectiveData,
    claimFields,
    consentFields,
    signatureData,
    contentHash,
    documentRevision,
    legacy,
  )
  const missing = status.filter((s) => s.state === 'missing').map((s) => s.label)
  if (missing.length > 0) {
    return {
      ok: false,
      code: 'SIGNATURE_REQUIRED',
      message: '필수 서명이 완료되지 않았습니다.',
      roles: missing,
    }
  }
  const stale = status.filter((s) => s.state === 'stale').map((s) => s.label)
  if (stale.length > 0) {
    return {
      ok: false,
      code: 'SIGNATURE_STALE',
      message: '보험회사 또는 주요 청구내용이 변경되어 다시 서명이 필요합니다.',
      roles: stale,
    }
  }
  return { ok: true, contentHash }
}
export function claimSignatureDocumentRevision(contentHash, documents, fields) {
  const versions = documents.map(doc => [doc?.id ?? null, doc?.updated_at ?? doc?.updatedAt ?? null])
  return createHash('sha256').update(JSON.stringify([contentHash, versions, fields])).digest('hex')
}
