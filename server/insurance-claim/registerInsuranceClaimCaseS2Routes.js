import { isClaimRequestEditable } from './claimEditPolicy.js'
import multer from 'multer'
import { createHash, randomBytes } from 'node:crypto'
import { buildClaimRequestScopeWhere } from './claimRequestAccessScope.js'
import { buildClaimCaseScopeWhere } from './claimRequestAccessScope.js'
import {
  computeSignedContentHash,
  resolveEffectiveRequestData,
} from './claimCaseService.js'
import {
  getById as getClaimRequestById,
  listByCaseId,
  updateRequestSignatureData,
  appendRequestDownloadLog,
  updateRequestFax,
} from './repository/insuranceClaimRequestRepo.js'
import { getCaseById } from './repository/insuranceClaimCaseRepo.js'
import {
  buildClaimRequestSignatureStorageKey,
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
} from './storage/claimRequestAttachmentStorage.js'
import { getClaimDocumentObject } from './storage/claimDocumentStorage.js'
import {
  assertPngSignatureBytes,
  assertSignatureStorageKeyForRequest,
  loadSignaturePngForRequest,
} from './claimSignatureUtils.js'
import {
  signatureDataKeyForRole,
  CLAIM_SIGNER_ROLE_LABELS,
  isContractorConfirmedAsGuardian,
} from './claimSignerRoles.js'
import { claimRemoteBinding, loadRequestSignatureContext } from './claimSignatureContext.js'
import { getActiveDocumentForCompany } from './repository/insuranceClaimCompanyRepo.js'
import { generateCaseRequests, buildStampRequestFromCase } from './claimCaseGenerateService.js'
import { generateClaimRequestDocuments } from './claimRequestDocumentGeneration.js'
import { buildClaimFaxPrepPayload } from './claimFaxPrepService.js'
import { createResendSameCaseAndRequest } from './claimResendSameService.js'
import {
  revokeOpenLinksForCaseRole,
  createSignLink,
  hashClaimSignLinkToken,
} from './repository/insuranceClaimSignLinkRepo.js'
import {
  signClaimDocumentDownloadToken,
} from './claimSignedAccessTokens.js'
import { buildClaimGeneratedDownloadFileName } from './claimGeneratedDownloadNames.js'
import { buildContentDisposition } from '../lib/claimRequestFileBundle.js'
import { normalizeClaimFaxNumberInput } from './claimSignatureUtils.js'
import { enrichCaseRequestsWithPdfStale } from './claimPdfStale.js'
import { layoutCheckClaimCase } from './claimCaseLayoutCheckService.js'

const uploadSignature = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
})

function parsePositiveInt(raw) {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) return null
  return n
}

function resolvePublicOrigin(req) {
  const env = String(process.env.PUBLIC_APP_ORIGIN ?? '').trim().replace(/\/$/, '')
  if (env) return env
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'https').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] ?? req.get('host') ?? '').split(',')[0].trim()
  if (!host) return ''
  return `${proto}://${host}`
}

async function loadCaseScoped(pool, req, caseId) {
  const scope = buildClaimCaseScopeWhere(req)
  const row = await getCaseById(pool, req.insuranceClaimGaId, caseId, scope)
  if (!row) return null
  return enrichCaseRequestsWithPdfStale(pool, row)
}

async function loadRequestInCase(pool, req, caseId, requestId) {
  const scope = buildClaimRequestScopeWhere(req)
  const request = await getClaimRequestById(pool, req.insuranceClaimGaId, requestId, scope)
  if (!request || request.caseId !== caseId) return null
  return request
}

async function documentIdsForCompany(pool, companyId) {
  const claim = await getActiveDocumentForCompany(pool, companyId, 'claim_form')
  const consent = await getActiveDocumentForCompany(pool, companyId, 'consent_form')
  const ids = []
  if (claim?.id) ids.push(claim.id)
  if (consent?.id) ids.push(consent.id)
  return ids
}

function storageKeyFromMetadata(request, kind) {
  const docs = request.generatedDocumentMetadata?.documents ?? []
  const found = docs.find((d) => d.kind === kind || d.type === kind)
  return found?.storageKey ?? null
}

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool, claimRequestMw: unknown[], resolveClaimActorUserId: Function, resolveClaimStorageUserId: Function, handleDbError: Function, jwtSecret: string }} deps
 */
export function registerInsuranceClaimCaseS2Routes(apiRouter, deps) {
  const {
    pool,
    claimRequestMw,
    resolveClaimActorUserId,
    resolveClaimStorageUserId,
    handleDbError,
    jwtSecret,
  } = deps

  apiRouter.post(
    '/insurance-claim/cases/:caseId/requests/:requestId/signatures',
    ...claimRequestMw,
    uploadSignature.single('file'),
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const role = String(req.body?.role ?? 'insured').trim()
        if (!CLAIM_SIGNER_ROLE_LABELS[role]) {
          return res.status(400).json({ message: '서명 역할이 올바르지 않습니다.' })
        }
        const method = String(req.body?.method ?? 'in_person').trim()
        if (method !== 'in_person') {
          return res.status(400).json({ message: '대면 서명만 이 API에서 처리합니다.' })
        }
        const caseRow = await loadCaseScoped(pool, req, caseId)
        if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        const scope = buildClaimRequestScopeWhere(req)
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })

        const isJson = req.is('application/json')
        const encoded = req.body?.signaturePngBase64
        if (isJson && (!req.body?.documentRevision || !req.body?.personKey || req.body?.consentConfirmed !== 'true')) {
          return res.status(400).json({ message: '서명 대상자, 문서 버전과 동의를 확인해 주세요.' })
        }
        if (isJson && (typeof encoded !== 'string' || encoded.length > 1_400_000 ||
          encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))) {
          return res.status(400).json({ message: '서명 이미지 인코딩 또는 크기가 올바르지 않습니다.' })
        }
        const bytes = isJson ? Buffer.from(encoded, 'base64') : req.file?.buffer
        if (!bytes?.length) return res.status(400).json({ message: '서명 이미지를 선택해 주세요.' })
        const png = assertPngSignatureBytes(bytes)
        if (!png.ok) return res.status(400).json({ message: png.message })

        const applyRaw = req.body?.applyToRequestIds ?? req.body?.apply_to_request_ids
        let ids = applyRaw
        if (typeof applyRaw === 'string') {
          try { ids = JSON.parse(applyRaw) } catch { return res.status(400).json({ message: '동의 문서 목록이 올바르지 않습니다.' }) }
        }
        if (Array.isArray(ids) && ids.some(id => Number(id) !== requestId)) {
          return res.status(400).json({ message: '서명할 문서를 다시 확인해 주세요.' })
        }
        if (!caseRow.editable || !isClaimRequestEditable(request)) {
          return res.status(409).json({ message: '작성 중인 청구만 서명을 변경할 수 있습니다.' })
        }
        const ctx = await loadRequestSignatureContext(pool, caseRow, request, jwtSecret)
        const signer = ctx.requiredSigners.find(item => item.role === role && !item.missingSigner && item.personName)
        if (!ctx.documentsReady || !signer) {
          return res.status(400).json({ message: '서명 대상자와 청구서·동의서를 확인해 주세요.' })
        }
        const reviewedRevision = String(req.body?.documentRevision ?? '').trim()
        if ((reviewedRevision || req.body?.personKey) &&
          (reviewedRevision !== ctx.documentRevision || req.body?.personKey !== signer.personKey)) {
          return res.status(409).json({ message: '서명 대상자 또는 문서가 변경되었습니다. 다시 확인해 주세요.' })
        }
        const userId = resolveClaimStorageUserId(req, request)
        if (!userId) return res.status(500).json({ message: '서명 저장 사용자 정보를 확인할 수 없습니다.' })
        const storageKey = buildClaimRequestSignatureStorageKey(userId, requestId, role, 'signature.png')
        const scoped = assertSignatureStorageKeyForRequest(storageKey, userId, requestId)
        if (!scoped.ok) return res.status(400).json({ message: scoped.message })
        await putClaimRequestAttachmentObject(storageKey, bytes, 'image/png')
        const unifiedGuardianConsent =
          req.body?.unifiedGuardianConsent === true || req.body?.unifiedGuardianConsent === 'true'
        const baseMeta = {
          storageKey,
          signedAt: new Date().toISOString(),
          method: 'in_person',
          signerName: signer.personName,
          contentHash: ctx.contentHash,
          documentRevision: ctx.documentRevision,
          ...(req.body?.consentConfirmed === 'true' ? { consentConfirmedAt: new Date().toISOString() } : {}),
        }
        /** @type {Record<string, object>} */
        const signaturePatch = {
          [signatureDataKeyForRole(role)]: baseMeta,
        }
        if (role === 'contractor' && unifiedGuardianConsent) {
          const common = caseRow.commonData ?? {}
          const overrides = request.companyOverrides ?? {}
          if (!isContractorConfirmedAsGuardian(common, overrides, ctx.effective)) {
            return res.status(400).json({ message: '계약자·법정대리인 통합 서명 조건을 확인해 주세요.' })
          }
          const unifiedEntries = ctx.requiredSigners.filter((item) => item.unifiedWithRole === 'contractor')
          if (!unifiedEntries.length) {
            return res.status(400).json({ message: '통합 법정대리인 서명 대상을 확인해 주세요.' })
          }
          const consentedRoles = unifiedEntries.map((item) => item.role)
          for (const entry of unifiedEntries) {
            signaturePatch[signatureDataKeyForRole(entry.role)] = {
              ...baseMeta,
              unifiedConsent: true,
              consentedRoles,
            }
          }
        }
        const updated = await updateRequestSignatureData(pool, req.insuranceClaimGaId, requestId, signaturePatch, ctx.contentHash, scope, { merge: true })
        if (!updated) return res.status(409).json({ message: '청구 상태가 변경되었습니다.' })
        res.json({ ok: true, role, contentHash: ctx.contentHash })
      } catch (error) {
        if (error?.code === 'CLAIM_REQUEST_LOCKED') return res.status(409).json({ message: error.message })
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.delete(
    '/insurance-claim/cases/:caseId/requests/:requestId/signatures',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const role = String(req.query?.role ?? '').trim()
        if (!CLAIM_SIGNER_ROLE_LABELS[role]) {
          return res.status(400).json({ message: '서명 역할이 올바르지 않습니다.' })
        }
        const caseRow = await loadCaseScoped(pool, req, caseId)
        if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        const scope = buildClaimRequestScopeWhere(req)
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })

        if (!caseRow.editable) return res.status(409).json({ message: '제출 또는 확정된 청구 건은 변경할 수 없습니다.' })
        const signatureData = { ...(request.signatureData ?? {}) }
        signatureData[signatureDataKeyForRole(role)] = {
          signatureClearedAt: new Date().toISOString(),
        }
        const effective = resolveEffectiveRequestData(caseRow.commonData ?? {}, request.companyOverrides ?? {})
        const documentIds = await documentIdsForCompany(pool, request.insuranceCompanyId)
        const contentHash = computeSignedContentHash(effective, request.insuranceCompanyId, documentIds)
        const updated = await updateRequestSignatureData(
          pool,
          req.insuranceClaimGaId,
          requestId,
          signatureData,
          contentHash,
          scope,
        )
        res.json({ request: updated })
      } catch (error) {
        if (error?.code === 'CLAIM_REQUEST_LOCKED') return res.status(409).json({ message: error.message })
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.get(
    '/insurance-claim/cases/:caseId/requests/:requestId/signatures/image',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const role = String(req.query?.role ?? '').trim()
        if (!CLAIM_SIGNER_ROLE_LABELS[role]) {
          return res.status(400).json({ message: '서명 역할이 올바르지 않습니다.' })
        }
        const caseRow = await loadCaseScoped(pool, req, caseId)
        if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })

        const dataKey = signatureDataKeyForRole(role)
        const original = request.signatureData?.[dataKey]
        if (!original) return res.status(404).json({ message: '저장된 서명이 없습니다.' })

        const png = await loadSignaturePngForRequest({
          original,
          request,
          getObject: getClaimRequestAttachmentObject,
          extraUserIds: [resolveClaimStorageUserId(req, request)],
        })
        const validated = assertPngSignatureBytes(png)
        if (!validated.ok) return res.status(404).json({ message: '저장된 서명을 불러올 수 없습니다.' })
        res.setHeader('Content-Type', 'image/png')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Cache-Control', 'private, no-store')
        res.send(png)
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.get('/insurance-claim/cases/:caseId/signature-status', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.caseId)
      const caseRow = await loadCaseScoped(pool, req, caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const scope = buildClaimRequestScopeWhere(req)
      const requests = await listByCaseId(pool, req.insuranceClaimGaId, caseId, scope)
      const out = []
      for (const request of requests) {
        const ctx = await loadRequestSignatureContext(pool, caseRow, request, jwtSecret)
        out.push({
          requestId: request.id,
          requiredSigners: ctx.requiredSigners,
          documentRevision: ctx.documentRevision,
          documentsReady: ctx.documentsReady,
          locked: !caseRow.editable || !isClaimRequestEditable(request),
        })
      }
      res.json({ requests: out })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/insurance-claim/cases/:caseId/sign-links', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.caseId)
      const role = String(req.body?.role ?? '').trim()
      if (!CLAIM_SIGNER_ROLE_LABELS[role]) {
        return res.status(400).json({ message: '서명 역할이 올바르지 않습니다.' })
      }
      const caseRow = await loadCaseScoped(pool, req, caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const scope = buildClaimRequestScopeWhere(req)
      const allRequests = await listByCaseId(pool, req.insuranceClaimGaId, caseId, scope)
      const rawIds = req.body?.requestIds ?? req.body?.request_ids
      const wanted = Array.isArray(rawIds) && rawIds.length ? new Set(rawIds.map(parsePositiveInt)) : null
      const requestIds = []
      const bindings = []
      let personKey
      for (const request of allRequests) {
        if (wanted && !wanted.has(request.id)) continue
        if (!caseRow.editable || !isClaimRequestEditable(request)) continue
        const ctx = await loadRequestSignatureContext(pool, caseRow, request, jwtSecret)
        let signer = ctx.requiredSigners.find(item => item.role === role && !item.missingSigner && item.personName)
        if (!signer && role === 'contractor') {
          const hasUnifiedPending = ctx.requiredSigners.some(
            (item) => item.unifiedWithRole === 'contractor' && !item.missingSigner && item.personName,
          )
          if (hasUnifiedPending) {
            signer = ctx.requiredSigners.find(
              (item) => item.role === 'contractor' && !item.missingSigner && item.personName,
            )
          }
        }
        if (!ctx.documentsReady || !signer) continue
        if (personKey && personKey !== signer.personKey) {
          return res.status(409).json({ message: '서명 대상자가 다른 문서를 함께 요청할 수 없습니다.' })
        }
        personKey = signer.personKey
        requestIds.push(request.id)
        bindings.push({ id: request.id, personKey, revision: ctx.documentRevision })
      }
      if (!requestIds.length || (wanted && wanted.size !== requestIds.length)) {
        return res.status(400).json({ message: '서명 대상자와 청구서·동의서를 확인해 주세요.' })
      }

      await revokeOpenLinksForCaseRole(pool, caseId, role)
      const token = `v2_${randomBytes(32).toString('base64url')}_${claimRemoteBinding(caseId, role, bindings, jwtSecret)}`
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000)
      await createSignLink(pool, {
        caseId,
        requestIds,
        signerRole: role,
        tokenHash: hashClaimSignLinkToken(token),
        expiresAt,
        createdBy: resolveClaimActorUserId(req),
      })
      const origin = resolvePublicOrigin(req)
      const url = origin ? `${origin}/claim-sign/${token}` : `/claim-sign/${token}`
      res.status(201).json({ url, expiresAt: expiresAt.toISOString() })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/cases/:caseId/layout-check', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.caseId)
      const caseRow = await loadCaseScoped(pool, req, caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const scope = buildClaimRequestScopeWhere(req)
      const requests = await listByCaseId(pool, req.insuranceClaimGaId, caseId, scope)
      if (requests.length === 0) {
        return res.json({ ok: true, problems: [] })
      }
      const result = await layoutCheckClaimCase(pool, caseRow, requests)
      const problems = result.problems.map((p) => ({
        companyName: p.companyName,
        documentKind: p.documentKind,
        fieldKey: p.fieldKey,
        fieldLabel: p.fieldLabel,
        maxChars: p.maxChars,
        currentChars: p.currentChars,
        message: p.message,
      }))
      res.json({ ok: result.ok, problems })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/insurance-claim/cases/:caseId/generate', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.caseId)
      const caseRow = await loadCaseScoped(pool, req, caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const scope = buildClaimRequestScopeWhere(req)
      const caseScope = buildClaimCaseScopeWhere(req)
      let requests = await listByCaseId(pool, req.insuranceClaimGaId, caseId, scope)
      const rawIds = req.body?.requestIds ?? req.body?.request_ids
      if (Array.isArray(rawIds) && rawIds.length > 0) {
        const selected = new Set(rawIds.map((id) => parsePositiveInt(id)).filter((id) => id != null))
        requests = requests.filter((r) => selected.has(r.id))
      }
      if (!caseRow.editable) return res.status(409).json({ message: '제출 또는 확정된 청구 건은 변경할 수 없습니다.' })
      requests = requests.filter(isClaimRequestEditable)
      if (requests.length === 0) {
        return res.status(400).json({ message: '생성할 청구 요청이 없습니다.' })
      }
      const storageUserId = resolveClaimStorageUserId(req, requests[0])
      const userId = resolveClaimActorUserId(req)
      const result = await generateCaseRequests({
        pool,
        gaId: req.insuranceClaimGaId,
        caseRow,
        requests,
        storageUserId,
        userId,
        scope,
        caseScope,
        customerId: caseRow.customerId,
      })
      if (!result.ok) {
        return res.status(result.httpStatus ?? 400).json({
          message: result.message,
          code: result.code,
          labels: result.labels,
          roles: result.roles,
          fieldKey: result.fieldKey,
          fieldLabel: result.fieldLabel,
          problems: result.problems,
        })
      }
      const full = await loadCaseScoped(pool, req, caseId)
      res.json({ case: full, requests: result.requests })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get(
    '/insurance-claim/cases/:caseId/requests/:requestId/preview/:kind',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const kind = String(req.params.kind ?? '').trim()
        if (kind !== 'claim' && kind !== 'consent') {
          return res.status(400).json({ message: '미리보기 종류는 claim 또는 consent 여야 합니다.' })
        }
        const caseRow = await loadCaseScoped(pool, req, caseId)
        if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })

        const stampRequest = buildStampRequestFromCase(caseRow, {
          id: request.id,
          insuranceCompanyId: request.insuranceCompanyId,
          insuranceCompanyName: request.insuranceCompanyName ?? request.companyName ?? null,
          companyOverrides: request.companyOverrides ?? {},
          signatureData: {},
        })
        const gen = await generateClaimRequestDocuments({
          pool,
          request: stampRequest,
          storageUserId: 'agent-preview',
          includeSignatures: false,
          persist: false,
          caseAttachments: [],
        })
        if (!gen.ok) return res.status(400).json({ message: gen.message, code: gen.code })
        const doc = gen.metadata.documents.find((d) => d.kind === kind)
        const buffer = doc?.previewBuffer ?? null
        if (!buffer?.length) {
          return res.status(404).json({ message: '미리보기를 생성할 수 없습니다.' })
        }
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Content-Disposition', buildContentDisposition('preview.pdf', 'inline'))
        res.setHeader('Cache-Control', 'private, no-store')
        res.end(buffer)
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.get(
    '/insurance-claim/cases/:caseId/requests/:requestId/documents/:kind',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const kind = String(req.params.kind ?? '').trim()
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        const caseRow = await loadCaseScoped(pool, req, caseId)
        const summary = caseRow?.requests.find(item => item.id === requestId)
        if (!summary) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        if (summary.pdfStale) return res.status(409).json({ message: '청구 내용이 변경되었습니다. PDF를 다시 생성해 주세요.' })
        const storageKey = storageKeyFromMetadata(summary, kind)
        if (!storageKey) return res.status(404).json({ message: '생성된 문서를 찾을 수 없습니다.' })
        const buffer = await getClaimDocumentObject(storageKey)
        const docs = summary.generatedDocumentMetadata?.documents ?? []
        const meta = docs.find((d) => d.kind === kind || d.type === kind) ?? {}
        const mode = String(req.query?.disposition ?? 'attachment') === 'inline' ? 'inline' : 'attachment'
        const scope = buildClaimRequestScopeWhere(req)
        await appendRequestDownloadLog(
          pool,
          req.insuranceClaimGaId,
          requestId,
          {
            kind,
            at: new Date().toISOString(),
            userId: resolveClaimActorUserId(req),
            platform: String(req.headers['x-client-platform'] ?? 'web'),
          },
          scope,
        )
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader(
          'Content-Disposition',
          buildContentDisposition(kind === 'full'
            ? buildClaimGeneratedDownloadFileName(caseRow.commonData?.insured?.name ?? '', request.insuranceCompanyName ?? summary.companyName ?? '', kind, caseRow.createdAt ?? summary.generatedDocumentMetadata?.generatedAt)
            : String(meta.fileName ?? `${kind}.pdf`), mode),
        )
        res.setHeader('Cache-Control', 'private, no-store')
        res.end(buffer)
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.get(
    '/insurance-claim/cases/:caseId/requests/:requestId/documents/:kind/link',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const kind = String(req.params.kind ?? '').trim()
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        const caseRow = await loadCaseScoped(pool, req, caseId)
        const summary = caseRow?.requests.find(item => item.id === requestId)
        if (!summary) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        if (summary.pdfStale) return res.status(409).json({ message: '청구 내용이 변경되었습니다. PDF를 다시 생성해 주세요.' })
        const storageKey = storageKeyFromMetadata(summary, kind)
        if (!storageKey) return res.status(404).json({ message: '생성된 문서를 찾을 수 없습니다.' })
        const token = signClaimDocumentDownloadToken(
          {
            gaId: req.insuranceClaimGaId,
            requestId,
            kind,
            storageKey,
          },
          jwtSecret,
        )
        const origin = resolvePublicOrigin(req)
        const path = `/api/public/claim-documents/${encodeURIComponent(token)}`
        res.json({ url: origin ? `${origin}${path}` : path, expiresInSeconds: 600 })
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.post(
    '/insurance-claim/cases/:caseId/requests/:requestId/resend-same',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const caseRow = await loadCaseScoped(pool, req, caseId)
        if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        const scope = buildClaimRequestScopeWhere(req)
        const caseScope = buildClaimCaseScopeWhere(req)
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        const result = await createResendSameCaseAndRequest({
          pool,
          gaId: req.insuranceClaimGaId,
          scope,
          caseScope,
          sourceCase: caseRow,
          sourceRequest: request,
          userId: resolveClaimActorUserId(req),
          createdBy: resolveClaimActorUserId(req),
        })
        if (!result.ok) {
          return res.status(result.httpStatus ?? 400).json({ message: result.message })
        }
        res.status(201).json(result)
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.get(
    '/insurance-claim/cases/:caseId/requests/:requestId/fax',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        const payload = await buildClaimFaxPrepPayload(
          pool,
          req.insuranceClaimGaId,
          String(req.user?.id ?? ''),
          request,
        )
        res.json(payload)
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.patch(
    '/insurance-claim/cases/:caseId/requests/:requestId/fax',
    ...claimRequestMw,
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.caseId)
        const requestId = parsePositiveInt(req.params.requestId)
        const request = await loadRequestInCase(pool, req, caseId, requestId)
        if (!request) return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
        const normalized = normalizeClaimFaxNumberInput(req.body?.faxNumber ?? req.body?.fax_number)
        if (!normalized.ok) return res.status(400).json({ message: normalized.message })
        const confirmed = Boolean(req.body?.confirmed)
        const scope = buildClaimRequestScopeWhere(req)
        const updated = await updateRequestFax(
          pool,
          req.insuranceClaimGaId,
          requestId,
          {
            faxNumber: normalized.digits,
            faxNumberSource: 'manual',
            faxConfirmedAt: confirmed ? new Date().toISOString() : request.faxConfirmedAt,
            faxStatus: 'pending',
          },
          scope,
        )
        // fax_status 'sent' 는 팩스 발송(finish/enqueue) 경로에서 동기화한다.
        res.json({ request: updated })
      } catch (error) {
        handleDbError(error, req, res)
      }
    },
  )
}
