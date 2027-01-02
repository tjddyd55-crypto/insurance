import { isClaimRequestEditable } from './claimEditPolicy.js'
import { getCaseById } from './repository/insuranceClaimCaseRepo.js'
import { enrichCaseRequestsWithPdfStale } from './claimPdfStale.js'
import { buildClaimGeneratedDownloadFileName } from './claimGeneratedDownloadNames.js'
import { claimRemoteBinding, loadRequestSignatureContext } from './claimSignatureContext.js'
import {
  getSignLinkByTokenHash,
  hashClaimSignLinkToken,
  incrementVerifyFailures,
  markSignLinkVerified,
  markSignLinkCompleted,
} from './repository/insuranceClaimSignLinkRepo.js'
import { listByCaseId, getById as getClaimRequestById, updateRequestSignatureData } from './repository/insuranceClaimRequestRepo.js'
import {
  maskKoreanPersonName,
  verifyPersonBirth6,
  assertPngSignatureBytes,
  assertSignatureStorageKeyForRequest,
} from './claimSignatureUtils.js'
import {
  personRecordForSignerVerification,
  publicSignerRoleLabelForLink,
  signatureDataKeyForRole,
  signatureRolesInForm,
  resolveClaimSignerPerson,
  isContractorConfirmedAsGuardian,
} from './claimSignerRoles.js'
import {
  signClaimSignSessionToken,
  verifyClaimAccessToken,
  CLAIM_SIGN_SESSION_KIND,
  CLAIM_DOCUMENT_DOWNLOAD_KIND,
} from './claimSignedAccessTokens.js'
import { buildStampRequestFromCase } from './claimCaseGenerateService.js'
import { generateClaimRequestDocuments } from './claimRequestDocumentGeneration.js'
import {
  getActiveDocumentForCompany,
  listDocumentFields,
} from './repository/insuranceClaimCompanyRepo.js'
import { claimFieldRowToDto } from './claimFieldDto.js'
import { buildClaimRequestSignatureStorageKey, putClaimRequestAttachmentObject } from './storage/claimRequestAttachmentStorage.js'
import { getClaimDocumentObject } from './storage/claimDocumentStorage.js'
import { buildContentDisposition } from '../lib/claimRequestFileBundle.js'

function linkGone(res, message = '서명 링크를 사용할 수 없습니다.') {
  return res.status(410).json({ message })
}

async function loadCaseRowById(pool, caseId) {
  const { rows } = await pool.query(
    `SELECT * FROM insurance_claim_cases WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [caseId],
  )
  const row = rows[0]
  if (!row) return null
  return {
    id: row.id,
    gaId: row.ga_id,
    customerId: row.customer_id,
    commonData: row.common_data ?? {},
    attachments: row.attachments ?? [],
  }
}

async function signatureRolesForLink(pool, link) {
  const ids = Array.isArray(link.requestIds) ? link.requestIds : []
  if (!ids.length) return new Set()
  const requestId = Number(ids[0])
  const { rows } = await pool.query(
    `SELECT insurance_company_id FROM insurance_claim_requests WHERE id = $1 LIMIT 1`,
    [requestId],
  )
  const companyId = rows[0]?.insurance_company_id
  if (!companyId) return new Set()
  const claimDoc = await getActiveDocumentForCompany(pool, companyId, 'claim_form')
  const consentDoc = await getActiveDocumentForCompany(pool, companyId, 'consent_form')
  const claimFields = claimDoc ? (await listDocumentFields(pool, claimDoc.id)).map(claimFieldRowToDto) : []
  const consentFields = consentDoc
    ? (await listDocumentFields(pool, consentDoc.id)).map(claimFieldRowToDto)
    : []
  return signatureRolesInForm(claimFields, consentFields)
}

async function loadLinkState(pool, token) {
  const link = await getSignLinkByTokenHash(pool, hashClaimSignLinkToken(token))
  if (!link) return { ok: false, reason: 'not_found' }
  if (link.revokedAt) return { ok: false, reason: 'revoked', link }
  if (link.completedAt) return { ok: false, reason: 'completed', link }
  if (new Date(link.expiresAt).getTime() < Date.now()) return { ok: false, reason: 'expired', link }
  if ((link.verifyFailures ?? 0) >= 5) return { ok: false, reason: 'locked', link }
  return { ok: true, link }
}

async function loadRemoteSignatureTargets(pool, token, link, caseRow, secret) {
  if (!/^v2_[\w-]{43}_[\w-]{43}$/.test(token)) return { valid: true, targets: null }
  const scope = { clause: 'TRUE', params: [] }
  const role = link.signerRole
  const targets = []
  for (const id of link.requestIds ?? []) {
    const request = await getClaimRequestById(pool, caseRow.gaId, Number(id), scope)
    if (!request || Number(request.caseId) !== Number(link.caseId) ||
      !isClaimRequestEditable(request)) return { valid: false }
    const ctx = await loadRequestSignatureContext(pool, caseRow, request, secret)
    const signer = ctx.requiredSigners.find(item => item.role === role && !item.missingSigner && item.personName)
    if (!ctx.documentsReady || !signer) return { valid: false }
    targets.push({ request, ctx, signer })
  }
  const fingerprint = claimRemoteBinding(Number(link.caseId), role, targets.map(({ request, ctx, signer }) => ({
    id: request.id, personKey: signer.personKey, revision: ctx.documentRevision,
  })), secret)
  return { valid: targets.length > 0 && token.slice(-43) === fingerprint, targets }
}

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool, jwtSecret: string, handleDbError: Function }} deps
 */
export function registerClaimPublicSignApi(apiRouter, deps) {
  const { pool, jwtSecret, handleDbError } = deps

  apiRouter.get('/public/claim-sign/:token', async (req, res) => {
    try {
      const token = String(req.params.token ?? '')
      const state = await loadLinkState(pool, token)
      if (!state.ok) return linkGone(res)
      const link = state.link
      const caseRow = await loadCaseRowById(pool, link.caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const bound = await loadRemoteSignatureTargets(pool, token, link, caseRow, jwtSecret)
      if (!bound.valid) return linkGone(res, '서명 대상자 또는 문서가 변경되었습니다. 새 링크를 요청해 주세요.')
      const rolesInForm = bound.targets ? new Set() : await signatureRolesForLink(pool, link)
      const first = bound.targets?.[0]
      const person = first
        ? resolveClaimSignerPerson(caseRow.commonData, first.ctx.effective, first.signer.signedBy ?? first.signer.role)
        : personRecordForSignerVerification(
          caseRow.commonData,
          link.signerRole,
          rolesInForm,
          bound.targets?.[0]?.request?.companyOverrides ?? {},
          bound.targets?.[0]?.ctx?.effective ?? null,
        )
      const companies = []
      const ids = Array.isArray(link.requestIds) ? link.requestIds : []
      for (const requestId of ids) {
        const { rows } = await pool.query(
          `SELECT r.id, c.company_name FROM insurance_claim_requests r
           JOIN insurance_companies c ON c.id = r.insurance_company_id
           WHERE r.id = $1 AND r.case_id = $2 LIMIT 1`,
          [requestId, link.caseId],
        )
        if (rows[0]?.company_name) companies.push(rows[0].company_name)
      }
      const unifiedGuardianConsent =
        link.signerRole === 'contractor' &&
        (first?.ctx?.requiredSigners ?? []).some((item) => item.unifiedWithRole === 'contractor')
      res.json({
        status: link.completedAt ? 'completed' : 'open',
        expiresAt: link.expiresAt,
        signerRoleLabel: unifiedGuardianConsent
          ? '계약자·법정대리인'
          : (first?.signer.label ?? publicSignerRoleLabelForLink(caseRow.commonData, link.signerRole, rolesInForm)),
        maskedSignerName: maskKoreanPersonName(person?.name),
        companies,
        ...(unifiedGuardianConsent ? { unifiedGuardianConsent: true } : {}),
      })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/public/claim-sign/:token/verify', async (req, res) => {
    try {
      const token = String(req.params.token ?? '')
      const state = await loadLinkState(pool, token)
      if (!state.ok) {
        if (state.reason === 'locked') return linkGone(res, '본인확인 시도 횟수를 초과했습니다.')
        return linkGone(res)
      }
      const link = state.link
      const caseRow = await loadCaseRowById(pool, link.caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const bound = await loadRemoteSignatureTargets(pool, token, link, caseRow, jwtSecret)
      if (!bound.valid) return linkGone(res, '서명 대상자 또는 문서가 변경되었습니다. 새 링크를 요청해 주세요.')
      const rolesInForm = bound.targets ? new Set() : await signatureRolesForLink(pool, link)
      const first = bound.targets?.[0]
      const person = first
        ? resolveClaimSignerPerson(caseRow.commonData, first.ctx.effective, first.signer.signedBy ?? first.signer.role)
        : personRecordForSignerVerification(
          caseRow.commonData,
          link.signerRole,
          rolesInForm,
          first?.request?.companyOverrides ?? {},
          first?.ctx?.effective ?? null,
        )
      const birth6 = String(req.body?.birth6 ?? '').replace(/\D/g, '').slice(0, 6)
      if (!verifyPersonBirth6(person, birth6)) {
        const updated = await incrementVerifyFailures(pool, link.id)
        if ((updated?.verifyFailures ?? 0) >= 5) {
          return linkGone(res, '본인확인 시도 횟수를 초과했습니다.')
        }
        return res.status(401).json({ message: '생년월일이 일치하지 않습니다.' })
      }
      await markSignLinkVerified(pool, link.id)
      const session = signClaimSignSessionToken(
        { linkId: link.id, caseId: link.caseId, signerRole: link.signerRole },
        jwtSecret,
      )
      const linkRequestIds = (Array.isArray(link.requestIds) ? link.requestIds : []).map(Number)
      /** 보험회사가 여러 곳일 때 서류 버튼을 구분하기 위한 회사명(표시용). */
      const nameById = new Map()
      if (linkRequestIds.length > 0) {
        const { rows: nameRows } = await pool.query(
          `SELECT r.id, c.company_name
           FROM insurance_claim_requests r
           JOIN insurance_companies c ON c.id = r.insurance_company_id
           WHERE r.case_id = $1 AND r.id = ANY($2::int[])`,
          [link.caseId, linkRequestIds],
        )
        for (const row of nameRows) nameById.set(Number(row.id), String(row.company_name ?? ''))
      }
      const documents = linkRequestIds.map((requestId) => ({
        requestId,
        companyName: nameById.get(requestId) ?? '',
        kinds: ['claim', 'consent'],
      }))
      res.json({ session, documents })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/public/claim-sign/:token/documents/:requestId/:kind', async (req, res) => {
    try {
      const token = String(req.params.token ?? '')
      const requestId = Number(req.params.requestId)
      const kind = String(req.params.kind ?? '')
      if (!['claim', 'consent'].includes(kind)) return res.status(404).json({ message: '문서를 찾을 수 없습니다.' })
      const session = String(req.query?.session ?? '')
      const decoded = verifyClaimAccessToken(session, jwtSecret, CLAIM_SIGN_SESSION_KIND)
      if (!decoded || Number(decoded.linkId) < 1) return res.status(401).json({ message: '세션이 유효하지 않습니다.' })

      const state = await loadLinkState(pool, token)
      if (!state.ok) return linkGone(res)
      const link = state.link
      if (Number(decoded.linkId) !== Number(link.id)) return res.status(401).json({ message: '세션이 유효하지 않습니다.' })
      const allowed = (Array.isArray(link.requestIds) ? link.requestIds : []).map(Number)
      if (!allowed.includes(requestId)) return res.status(404).json({ message: '문서를 찾을 수 없습니다.' })

      const caseRow = await loadCaseRowById(pool, link.caseId)
      const { rows } = await pool.query(
        `SELECT r.*, c.company_name AS insurance_company_name
         FROM insurance_claim_requests r
         JOIN insurance_companies c ON c.id = r.insurance_company_id
         WHERE r.id = $1 AND r.case_id = $2 LIMIT 1`,
        [requestId, link.caseId],
      )
      const request = rows[0]
      if (!caseRow || !request) return res.status(404).json({ message: '문서를 찾을 수 없습니다.' })
      const bound = await loadRemoteSignatureTargets(pool, token, link, caseRow, jwtSecret)
      if (!bound.valid) return linkGone(res, '서명 대상자 또는 문서가 변경되었습니다. 새 링크를 요청해 주세요.')
      const dto = buildStampRequestFromCase(caseRow, {
        id: request.id,
        insuranceCompanyId: request.insurance_company_id,
        insuranceCompanyName: request.insurance_company_name,
        companyOverrides: request.company_overrides ?? {},
        signatureData: {},
      })
      const gen = await generateClaimRequestDocuments({
        pool,
        request: buildStampRequestFromCase(caseRow, dto),
        storageUserId: 'public-preview',
        includeSignatures: false,
        persist: false,
        caseAttachments: [],
      })
      if (!gen.ok) return res.status(400).json({ message: gen.message, code: gen.code })
      const doc = gen.metadata.documents.find((d) => d.kind === kind)
      const buffer = doc?.previewBuffer ?? null
      if (!buffer?.length) return res.status(404).json({ message: '미리보기를 생성할 수 없습니다.' })
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', buildContentDisposition('preview.pdf', 'inline'))
      res.end(buffer)
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/public/claim-sign/:token/sign', async (req, res) => {
    try {
      const token = String(req.params.token ?? '')
      const state = await loadLinkState(pool, token)
      if (!state.ok) return linkGone(res)
      const link = state.link
      if (!req.body?.agreeAll) return res.status(400).json({ message: '동의가 필요합니다.' })
      const session = String(req.body?.session ?? '')
      const decoded = verifyClaimAccessToken(session, jwtSecret, CLAIM_SIGN_SESSION_KIND)
      if (!decoded || Number(decoded.linkId) !== Number(link.id)) {
        return res.status(401).json({ message: '세션이 유효하지 않습니다.' })
      }
      const pngBase64 = String(req.body?.pngBase64 ?? '').trim()
      const buffer = Buffer.from(pngBase64, 'base64')
      const png = assertPngSignatureBytes(buffer)
      if (!png.ok) return res.status(400).json({ message: png.message })

      const caseRow = await loadCaseRowById(pool, link.caseId)
      if (!caseRow) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const role = link.signerRole
      const bound = await loadRemoteSignatureTargets(pool, token, link, caseRow, jwtSecret)
      if (!bound.valid) return linkGone(res, '서명 대상자 또는 문서가 변경되었습니다. 새 링크를 요청해 주세요.')
      const rolesInForm = bound.targets ? new Set() : await signatureRolesForLink(pool, link)
      const verifierPerson = personRecordForSignerVerification(
        caseRow.commonData,
        role,
        rolesInForm,
        bound.targets?.[0]?.request?.companyOverrides ?? {},
        bound.targets?.[0]?.ctx?.effective ?? null,
      )
      const signedAt = new Date().toISOString()
      const scope = { clause: 'TRUE', params: [] }

      for (const requestId of Array.isArray(link.requestIds) ? link.requestIds : []) {
        const target = bound.targets?.find(item => Number(item.request.id) === Number(requestId))
        const request = target?.request ?? await getClaimRequestById(pool, caseRow.gaId, Number(requestId), scope)
        if (!request || request.caseId !== link.caseId) continue
        const userId = request.createdBy ?? 'remote-sign'
        const storageKey = buildClaimRequestSignatureStorageKey(userId, requestId, role, 'signature.png')
        await putClaimRequestAttachmentObject(storageKey, buffer, 'image/png')
        const scoped = assertSignatureStorageKeyForRequest(storageKey, userId, requestId)
        if (!scoped.ok) return res.status(400).json({ message: scoped.message })

        const ctx = target?.ctx ?? await loadRequestSignatureContext(pool, caseRow, request, jwtSecret)
        const baseMeta = {
          storageKey,
          signedAt,
          method: 'remote',
          signerName: target?.signer.personName ?? verifierPerson?.name ?? '',
          contentHash: ctx.contentHash,
          documentRevision: ctx.documentRevision,
        }
        /** @type {Record<string, object>} */
        const signatureData = {
          [signatureDataKeyForRole(role)]: baseMeta,
        }
        const unifiedGuardian =
          role === 'contractor' &&
          isContractorConfirmedAsGuardian(
            caseRow.commonData ?? {},
            request.companyOverrides ?? {},
            ctx.effective,
          )
        if (unifiedGuardian) {
          const unifiedEntries = ctx.requiredSigners.filter((item) => item.unifiedWithRole === 'contractor')
          const consentedRoles = unifiedEntries.map((item) => item.role)
          for (const entry of unifiedEntries) {
            signatureData[signatureDataKeyForRole(entry.role)] = {
              ...baseMeta,
              unifiedConsent: true,
              consentedRoles,
            }
          }
        }
        const updated = await updateRequestSignatureData(
          pool,
          caseRow.gaId,
          Number(requestId),
          signatureData,
          ctx.contentHash,
          scope,
          { merge: true },
        )
        if (!updated) return linkGone(res)
      }
      await markSignLinkCompleted(pool, link.id)
      res.json({ ok: true })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/public/claim-documents/:signedToken', async (req, res) => {
    try {
      const decoded = verifyClaimAccessToken(
        String(req.params.signedToken ?? ''),
        jwtSecret,
        CLAIM_DOCUMENT_DOWNLOAD_KIND,
      )
      if (!decoded) return res.status(401).json({ message: '다운로드 링크가 유효하지 않습니다.' })
      const gaId = Number(decoded.gaId)
      const requestId = Number(decoded.requestId)
      if (!Number.isSafeInteger(gaId) || gaId < 1 || !Number.isSafeInteger(requestId) || requestId < 1) {
        return res.status(401).json({ message: '다운로드 링크가 유효하지 않습니다.' })
      }
      const request = await getClaimRequestById(pool, gaId, requestId, { clause: 'r.id = $1', params: [requestId] })
      if (!request?.caseId) return res.status(404).json({ message: '문서를 찾을 수 없습니다.' })
      const caseRow = await enrichCaseRequestsWithPdfStale(pool, await getCaseById(pool, gaId, request.caseId, { clause: 'k.id = $1', params: [request.caseId] }))
      const summary = caseRow?.requests.find(item => item.id === requestId)
      const document = summary?.generatedDocumentMetadata?.documents?.find(item =>
        item.kind === decoded.docKind || item.type === decoded.docKind)
      if (!summary || !document?.storageKey || document.storageKey !== decoded.storageKey) {
        return res.status(404).json({ message: '문서를 찾을 수 없습니다.' })
      }
      if (summary.pdfStale) return res.status(409).json({ message: '청구 내용이 변경되었습니다. 새 다운로드 링크를 요청해 주세요.' })
      const buffer = await getClaimDocumentObject(document.storageKey)
      const fileName = decoded.docKind === 'full'
        ? buildClaimGeneratedDownloadFileName(caseRow.commonData?.insured?.name ?? '', summary.companyName ?? '', 'full', caseRow.createdAt ?? summary.generatedDocumentMetadata?.generatedAt)
        : document.fileName ?? 'claim-document.pdf'
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', buildContentDisposition(fileName, 'attachment'))
      res.setHeader('Cache-Control', 'private, no-store')
      res.end(buffer)
    } catch (error) {
      res.status(404).json({ message: '문서를 찾을 수 없습니다.' })
    }
  })
}