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
} from './claimSignerRoles.js'
import {
  signClaimSignSessionToken,
  verifyClaimAccessToken,
  CLAIM_SIGN_SESSION_KIND,
  CLAIM_DOCUMENT_DOWNLOAD_KIND,
} from './claimSignedAccessTokens.js'
import { buildStampRequestFromCase } from './claimCaseGenerateService.js'
import { generateClaimRequestDocuments } from './claimRequestDocumentGeneration.js'
import { computeSignedContentHash, resolveEffectiveRequestData } from './claimCaseService.js'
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
      const rolesInForm = await signatureRolesForLink(pool, link)
      const person = personRecordForSignerVerification(
        caseRow.commonData,
        link.signerRole,
        rolesInForm,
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
      res.json({
        status: link.completedAt ? 'completed' : 'open',
        expiresAt: link.expiresAt,
        signerRoleLabel: publicSignerRoleLabelForLink(caseRow.commonData, link.signerRole, rolesInForm),
        maskedSignerName: maskKoreanPersonName(person?.name),
        companies,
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
      const rolesInForm = await signatureRolesForLink(pool, link)
      const person = personRecordForSignerVerification(
        caseRow.commonData,
        link.signerRole,
        rolesInForm,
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
      const session = String(req.query?.session ?? '')
      const decoded = verifyClaimAccessToken(session, jwtSecret, CLAIM_SIGN_SESSION_KIND)
      if (!decoded || Number(decoded.linkId) < 1) return res.status(401).json({ message: '세션이 유효하지 않습니다.' })

      const state = await loadLinkState(pool, token)
      if (!state.ok) return linkGone(res)
      const link = state.link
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
      const rolesInForm = await signatureRolesForLink(pool, link)
      const verifierPerson = personRecordForSignerVerification(caseRow.commonData, role, rolesInForm)
      const signedAt = new Date().toISOString()
      const scope = { clause: 'TRUE', params: [] }

      for (const requestId of Array.isArray(link.requestIds) ? link.requestIds : []) {
        const request = await getClaimRequestById(pool, caseRow.gaId, Number(requestId), scope)
        if (!request || request.caseId !== link.caseId) continue
        const userId = request.createdBy ?? 'remote-sign'
        const storageKey = buildClaimRequestSignatureStorageKey(userId, requestId, role, 'signature.png')
        await putClaimRequestAttachmentObject(storageKey, buffer, 'image/png')
        const scoped = assertSignatureStorageKeyForRequest(storageKey, userId, requestId)
        if (!scoped.ok) return res.status(400).json({ message: scoped.message })

        const effective = resolveEffectiveRequestData(caseRow.commonData ?? {}, request.companyOverrides ?? {})
        const claimDoc = await getActiveDocumentForCompany(pool, request.insuranceCompanyId, 'claim_form')
        const consentDoc = await getActiveDocumentForCompany(pool, request.insuranceCompanyId, 'consent_form')
        const documentIds = [claimDoc?.id, consentDoc?.id].filter(Boolean)
        const contentHash = computeSignedContentHash(effective, request.insuranceCompanyId, documentIds)
        const signatureData = { ...(request.signatureData ?? {}) }
        signatureData[signatureDataKeyForRole(role)] = {
          storageKey,
          signedAt,
          method: 'remote',
          signerName: verifierPerson?.name ?? '',
          contentHash,
        }
        await updateRequestSignatureData(
          pool,
          caseRow.gaId,
          Number(requestId),
          signatureData,
          contentHash,
          scope,
        )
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
      const buffer = await getClaimDocumentObject(String(decoded.storageKey ?? ''))
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', buildContentDisposition('claim-document.pdf', 'attachment'))
      res.setHeader('Cache-Control', 'private, no-store')
      res.end(buffer)
    } catch (error) {
      res.status(404).json({ message: '문서를 찾을 수 없습니다.' })
    }
  })
}