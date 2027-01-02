import { loadOwnedCustomerAppFile } from './claimAttachedSource.js'
import {registerFax} from '../fax/routes.js'
import multer from 'multer'
import { createHash, randomUUID } from 'node:crypto'
import { normalizeMultipartClaimAttachmentName } from './claimAttachmentFilename.js'
import { buildClaimCaseScopeWhere } from './claimRequestAccessScope.js'
import { validateClaimCaseAttachmentBytes, isHeicMime } from './claimCaseAttachmentValidation.js'
import { resolveAttachmentPageCount } from './claimCaseAttachmentUtils.js'
import {
  buildInitialCommonData,
  copyAttachmentsForReclaimCase,
  findDuplicateAttachment,
  mapLegacyRequestToAttachments,
  mapLegacyRequestToCommonData,
  resolveEffectiveRequestData,
  validateCaseAttachmentsPatch,
} from './claimCaseService.js'
import {
  appendCaseAttachments,
  createCase,
  findActiveCaseByCustomerClaimRequestId,
  getCaseById,
  initializeUntouchedCustomerAppAttachments,
  listCasesByCustomer,
  listUnassignedCompanyClaimDrafts,
  setCaseAttachments,
  softDeleteCase,
  updateCaseDraft,
} from './repository/insuranceClaimCaseRepo.js'
import {
  assessCompanyClaimReadiness,
  listActiveCompaniesWithAvailability,
} from './repository/insuranceClaimCompanyRepo.js'
import {
  createCaseLinkedDraft,
  getById as getClaimRequestById,
  listByCaseId,
  listLegacyByCustomerWithoutCase,
  softDeleteAllCaseRequests,
  softDeleteDraftRequestsForCompanies,
  updateRequestOverrides,
} from './repository/insuranceClaimRequestRepo.js'
import {
  getClaimRequestAttachmentObject,
  putClaimRequestAttachmentObject,
} from './storage/claimRequestAttachmentStorage.js'
import { buildInsuranceClaimCaseAttachmentKey } from '../storage/insuranceStorageKeys.js'
import { assertCustomerRowAccessibleByVisibility } from '../lib/customerRowVisibilitySql.js'
import { readInsuranceClaimDownloadBuffer } from './readInsuranceClaimDownloadBuffer.js'
import { buildContentDisposition } from '../lib/claimRequestFileBundle.js'
import { safeQuery } from '../utils/dbSafeQuery.js'
import { copyReclaimSignatures, syncReclaimCaseSignatures } from './copyReclaimSignatures.js'
import { enrichCaseRequestsWithPdfStale } from './claimPdfStale.js'

const MAX_ATTACH = 25 * 1024 * 1024
const uploadCaseAttachments = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACH },
})

function parsePositiveInt(raw) {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) return null
  return n
}

function parseCaseScope(req) {
  return buildClaimCaseScopeWhere(req)
}

async function assertCustomerAccessible(req, pool, customerId) {
  const ok = await assertCustomerRowAccessibleByVisibility(pool, safeQuery, req, customerId)
  if (!ok) {
    const error = new Error('고객을 찾을 수 없습니다.')
    error.httpStatus = 404
    throw error
  }
}

async function loadCustomerRow(pool, gaId, customerId) {
  const { rows } = await pool.query(
    `
    SELECT id, name, ssn, birth_date, gender, phone, address, job
    FROM customers
    WHERE id = $1 AND ga_id = $2 AND deleted_at IS NULL
    LIMIT 1
    `,
    [customerId, gaId],
  )
  return rows[0] ?? null
}

async function getCaseScoped(pool, req, caseId) {
  const row = await getCaseById(pool, req.insuranceClaimGaId, caseId, parseCaseScope(req))
  if (!row) return null
  return enrichCaseRequestsWithPdfStale(pool, row)
}

async function assertCustomerAppRequestForUser(pool, gaId, userId, customerId, appRequestId) {
  const { rows } = await pool.query(
    `
    SELECT r.id, r.title, r.memo, r.customer_id
    FROM customer_claim_requests r
    INNER JOIN customers c ON c.id = r.customer_id
    WHERE r.id = $1 AND r.customer_id = $2 AND c.ga_id = $3
      AND c.deleted_at IS NULL
      AND COALESCE(c.owner_user_id, c.user_id) = $4
    LIMIT 1
    `,
    [appRequestId, customerId, gaId, userId],
  )
  return rows[0] ?? null
}

function customerAppAttachment(row) {
  return {
    id: randomUUID(),
    source: 'customer_app',
    customerFileId: Number(row.id),
    customerClaimRequestId: Number(row.request_id),
    fileName: String(row.file_name ?? ''),
    contentType: String(row.content_type ?? ''),
    size: Number(row.file_size ?? 0),
    pageCount: null,
    rotation: 0,
    addedAt: new Date().toISOString(),
  }
}

async function loadCustomerAppAttachments(pool, gaId, userId, customerId, appRequestId) {
  const { rows: files } = await pool.query(
    `SELECT f.id, f.request_id, f.storage_key, f.file_name, f.content_type, f.file_size
       FROM customer_claim_request_files f
       JOIN customer_claim_requests r ON r.id = f.request_id AND r.customer_id = f.customer_id
       JOIN customers c ON c.id = f.customer_id
      WHERE f.request_id = $1 AND f.customer_id = $2 AND c.ga_id = $3
        AND c.deleted_at IS NULL AND COALESCE(c.owner_user_id, c.user_id) = $4
      ORDER BY f.sort_order ASC, f.id ASC`,
    [appRequestId, customerId, gaId, userId],
  )
  const failed = files.filter(file => !String(file.storage_key ?? '').trim())
  if (failed.length) {
    const names = failed.map(file => file.file_name || `파일 #${file.id}`)
    const error = new Error(`원본을 연결할 수 없는 파일 ${names.length}개(${names.join(', ')})가 있어 첨부를 등록하지 않았습니다.`)
    error.httpStatus = 422
    throw error
  }
  return files.map(customerAppAttachment)
}

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool, claimRequestMw: unknown[], resolveClaimActorUserId: (req: object) => string|null, resolveClaimStorageUserId: (req: object, row: object|null) => string, handleDbError: Function }} deps
 */
export function registerInsuranceClaimCaseRoutes(apiRouter, deps) {
  if(deps.adminMw) registerFax(apiRouter,deps,getCaseScoped)
  const { pool, claimRequestMw, resolveClaimActorUserId, resolveClaimStorageUserId, handleDbError, jwtSecret = '' } = deps

  apiRouter.get('/insurance-claim/customers/:customerId/new-draft', ...claimRequestMw, async (req, res) => {
    try {
      const customerId = parsePositiveInt(req.params.customerId)
      if (customerId == null) return res.status(400).json({ message: '고객을 선택해 주세요.' })
      await assertCustomerAccessible(req, pool, customerId)
      const customer = await loadCustomerRow(pool, req.insuranceClaimGaId, customerId)
      if (!customer) return res.status(404).json({ message: '고객을 찾을 수 없습니다.' })
      res.setHeader('Cache-Control', 'private, no-store')
      res.json({ commonData: buildInitialCommonData({ entryType: 'new', customer }) })
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/drafts-without-companies', ...claimRequestMw, async (req, res) => {
    try {
      const drafts = await listUnassignedCompanyClaimDrafts(pool, req.insuranceClaimGaId, parseCaseScope(req))
      res.json({ drafts })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/insurance-claim/cases', ...claimRequestMw, async (req, res) => {
    try {
      const customerId = parsePositiveInt(req.body?.customerId ?? req.body?.customer_id)
      const entryType = String(req.body?.entryType ?? req.body?.entry_type ?? 'new').trim()
      if (customerId == null) return res.status(400).json({ message: '고객을 선택해 주세요.' })
      if (entryType !== 'new' && entryType !== 'customer_app') {
        return res.status(400).json({ message: '진입 방식이 올바르지 않습니다.' })
      }
      await assertCustomerAccessible(req, pool, customerId)
      const userId = resolveClaimActorUserId(req)
      const gaId = req.insuranceClaimGaId
      const customerRow = await loadCustomerRow(pool, gaId, customerId)
      if (!customerRow) return res.status(404).json({ message: '고객을 찾을 수 없습니다.' })

      let customerAppRequest = null
      let customerClaimRequestId = null
      let attachments = []
      if (entryType === 'customer_app') {
        customerClaimRequestId = parsePositiveInt(
          req.body?.customerClaimRequestId ?? req.body?.customer_claim_request_id,
        )
        if (customerClaimRequestId == null) {
          return res.status(400).json({ message: '고객앱 청구 접수 ID가 필요합니다.' })
        }
        customerAppRequest = await assertCustomerAppRequestForUser(pool, gaId, userId, customerId, customerClaimRequestId)
        if (!customerAppRequest) {
          return res.status(404).json({ message: '고객앱 청구 접수를 찾을 수 없습니다.' })
        }
        const existing = await findActiveCaseByCustomerClaimRequestId(pool, gaId, customerClaimRequestId)
        if (existing) {
          const scope = parseCaseScope(req)
          let full = await getCaseById(pool, gaId, existing.id, scope)
          if (!full || full.customerClaimRequestId !== customerClaimRequestId || (Number(full.customerId) !== customerId && !(await assertCustomerRowAccessibleByVisibility(pool, safeQuery, req, full.customerId)))) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
          // Legacy cases have no intake marker. A previously edited case may have intentionally removed its files.
          const createdAt = new Date(full.createdAt).getTime()
          if (full.status === 'draft' && full.editable && full.attachments.length === 0 &&
              !full.commonData.claimData?.claimType && createdAt === new Date(full.updatedAt).getTime()) {
            const intakeFiles = await loadCustomerAppAttachments(pool, gaId, userId, customerId, customerClaimRequestId)
            if (intakeFiles.length) {
              await initializeUntouchedCustomerAppAttachments(pool, gaId, full.id, intakeFiles, scope)
              full = await getCaseById(pool, gaId, full.id, scope)
              if (!full) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
            }
          }
          return res.status(200).json({ case: full, existing: true })
        }
        attachments = await loadCustomerAppAttachments(pool, gaId, userId, customerId, customerClaimRequestId)
      }

      const commonData = buildInitialCommonData({
        entryType,
        customer: customerRow,
        customerAppRequest,
      })
      try {
        const created = await createCase(pool, {
          gaId,
          customerId,
          createdBy: userId,
          entryType,
          customerClaimRequestId,
          commonData,
          attachments,
        })
        const full = await getCaseById(pool, gaId, created.id, parseCaseScope(req))
        return res.status(201).json({ case: full, existing: false })
      } catch (error) {
        if (String(error?.code) === '23505' && entryType === 'customer_app') {
          const existing = await findActiveCaseByCustomerClaimRequestId(pool, gaId, customerClaimRequestId)
          if (existing) {
            const full = await getCaseById(pool, gaId, existing.id, parseCaseScope(req))
            if (!full || full.customerClaimRequestId !== customerClaimRequestId || (Number(full.customerId) !== customerId && !(await assertCustomerRowAccessibleByVisibility(pool, safeQuery, req, full.customerId)))) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
            return res.status(200).json({ case: full, existing: true })
          }
        }
        throw error
      }
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/cases/:id', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      if (caseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
      const item = await getCaseScoped(pool, req, caseId)
      if (!item) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      res.json({ case: item })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  const changeInsured = (copy) => async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      const target = parsePositiveInt(req.body?.insuredCustomerId)
      const expected = parsePositiveInt(req.body?.expectedCustomerId)
      const ga = req.insuranceClaimGaId
      const actor = resolveClaimActorUserId(req)
      if (!caseId || !target || !expected || expected === target || !actor)
        return res.status(400).json({ message: '교체할 고객을 확인해 주세요.' })
      const current = await getCaseScoped(pool, req, caseId)
      if (!current || String(current.createdBy) !== String(actor))
        return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      if (!current.editable || Number(current.customerId) !== expected || (!copy && current.status !== 'draft'))
        return res.status(409).json({ message: '작성 중인 청구만 수정할 수 있습니다. 새 청구로 저장해 주세요.' })
      await assertCustomerAccessible(req, pool, target)
      await assertCustomerAccessible(req, pool, expected)
      const customer = await loadCustomerRow(pool, ga, target)
      const common = req.body?.commonData
      const digits = value => String(value ?? '').replace(/\D/g, '')
      if (!customer || common?.contractorMode !== 'different' || !common?.contractor?.name?.trim() ||
          !customer.name || customer.name.trim() !== common.insured?.name?.trim() ||
          digits(customer.ssn) !== digits(common.insured.ssn))
        return res.status(400).json({ message: '피보험자와 계약자를 다시 확인해 주세요.' })
      const patch = {
        transfer: { target, expected, actor },
        commonData: {
          ...common,
          insured: { ...common.insured, customerId: target },
          contractor: { ...common.contractor, customerId: expected },
          guardianMode: 'contractor',
          guardianConfirmedAsContractor: false,
          guardian: null,
        },
      }
      const scope = parseCaseScope(req)
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const lock = await client.query(
          `SELECT k.id FROM insurance_claim_cases k JOIN customers t ON t.id=$3 AND t.ga_id=k.ga_id
           JOIN customers p ON p.id=k.customer_id AND p.ga_id=k.ga_id
           WHERE k.id=$1 AND k.ga_id=$2 AND k.customer_id=$4 AND k.created_by=$5
           AND COALESCE(t.owner_user_id,t.user_id)=k.created_by AND COALESCE(p.owner_user_id,p.user_id)=k.created_by
           AND t.deleted_at IS NULL AND p.deleted_at IS NULL AND k.deleted_at IS NULL
           AND k.common_data=$6::jsonb AND k.attachments=$7::jsonb FOR UPDATE OF k`,
          [caseId, ga, target, expected, actor, JSON.stringify(current.commonData), JSON.stringify(current.attachments)])
        const conflict = () => Object.assign(new Error('청구 상태가 변경되었거나 서명이 있습니다. 다시 열어 새 청구로 저장해 주세요.'), { code: 'CLAIM_CASE_LOCKED' })
        if (!lock.rowCount) throw conflict()
        let updated
        if (copy) {
          const created = await createCase(client, { gaId: ga, customerId: target, createdBy: actor,
            entryType: 'new', commonData: patch.commonData, attachments: [] })
          const userId = resolveClaimStorageUserId(req, current)
          const files = await copyAttachmentsForReclaimCase(current.attachments, {
            getBuffer: key => getClaimRequestAttachmentObject(key),
            putBuffer: (key, buf, type) => putClaimRequestAttachmentObject(key, buf, type),
            buildKey: fileName => buildInsuranceClaimCaseAttachmentKey({ userId, caseId: created.id, fileName }),
          })
          if (files.length !== current.attachments.length) throw conflict()
          await setCaseAttachments(client, ga, created.id, files, scope)
          const ids = req.body?.companyIds ?? current.requests.map(row => row.insuranceCompanyId)
          if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw conflict()
          for (const companyId of new Set(ids)) {
            const { ready } = await assessCompanyClaimReadiness(client, companyId)
            if (!ready) throw conflict()
            const original = current.requests.find(row => Number(row.insuranceCompanyId) === companyId)
            const companyOverrides = { ...(original?.companyOverrides ?? {}) }
            delete companyOverrides.contractor
            await createCaseLinkedDraft(client, {
              gaId: ga, customerId: target, insuranceCompanyId: companyId,
              caseId: created.id, insuredSnapshot: patch.commonData.insured,
              claimData: common.claimData ?? {}, paymentData: common.paymentData ?? {},
              companyOverrides, createdBy: actor,
            })
          }
          updated = await getCaseById(client, ga, created.id, scope)
        } else {
          const children = await client.query(
            `UPDATE insurance_claim_requests SET customer_id=$3, insured_snapshot=$5::jsonb,
              contractor_snapshot=$6::jsonb, contractor_same_as_insured=false,
              company_overrides=COALESCE(company_overrides,'{}'::jsonb) - 'contractor', updated_at=NOW()
             WHERE case_id=$1 AND ga_id=$2 AND customer_id=$4 AND deleted_at IS NULL
               AND status='draft' AND COALESCE(signature_data,'{}'::jsonb)='{}'::jsonb
               AND COALESCE(generated_document_metadata,'{}'::jsonb)='{}'::jsonb
               AND COALESCE(fax_status,'not_ready')='not_ready' RETURNING id`,
            [caseId, ga, target, expected, JSON.stringify(patch.commonData.insured), JSON.stringify(patch.commonData.contractor)])
          if (children.rowCount !== current.requests.length) throw conflict()
          updated = await updateCaseDraft(client, ga, caseId, patch, scope, current)
        }
        if (!updated || Number(updated.customerId) !== target) throw conflict()
        await client.query('COMMIT')
        res.json({ case: updated })
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally { client.release() }
    } catch (error) {
      if (error?.code === 'CLAIM_CASE_LOCKED') return res.status(409).json({ message: error.message })
      handleDbError(error, req, res)
    }
  }
  apiRouter.patch('/insurance-claim/cases/:id/insured', ...claimRequestMw, changeInsured(false))
  apiRouter.post('/insurance-claim/cases/:id/copy-insured', ...claimRequestMw, changeInsured(true))

  apiRouter.patch('/insurance-claim/cases/:id', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      if (caseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
      const current = await getCaseScoped(pool, req, caseId)
      if (!current) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const patch = {}
      if (req.body?.commonData !== undefined) patch.commonData = req.body.commonData
      if (req.body?.attachments !== undefined) {
        const check = validateCaseAttachmentsPatch(current.attachments, req.body.attachments)
        if (!check.ok) return res.status(400).json({ message: check.message })
        patch.attachments = req.body.attachments.map(item => {
          const original = current.attachments.find(a => String(a.id) === String(item.id))
          return { ...original, rotation: item.rotation ?? original.rotation }
        })
      }
      const updated = await updateCaseDraft(pool, req.insuranceClaimGaId, caseId, patch, parseCaseScope(req), current)
      if (updated.entryType === 'reclaim' && patch.commonData !== undefined) {
        const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
        await syncReclaimCaseSignatures(
          pool,
          updated,
          buildClaimRequestScopeWhere(req),
          jwtSecret,
          parseCaseScope(req),
        )
      }
      const full = await getCaseScoped(pool, req, caseId)
      res.json({ case: await enrichCaseRequestsWithPdfStale(pool, full ?? updated) })
    } catch (error) {
      if (error?.code === 'CLAIM_CASE_LOCKED') return res.status(409).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.delete('/insurance-claim/cases/:id', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      if (caseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
      const gaId = req.insuranceClaimGaId
      const caseScope = parseCaseScope(req)
      const deletedBy = resolveClaimActorUserId(req)
      const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        // Serialize with the provider's settings FOR UPDATE before it reads the case.
        await client.query('SELECT id FROM fax_settings WHERE id=1 FOR SHARE')
        const current = await getCaseById(client, gaId, caseId, caseScope)
        if (!current) {
          await client.query('ROLLBACK')
          return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        }
        await client.query('SELECT id FROM insurance_claim_cases WHERE id=$1 AND ga_id=$2 FOR UPDATE', [caseId, gaId])
        const children = await client.query(
          'SELECT id FROM insurance_claim_requests WHERE case_id=$1 AND ga_id=$2 AND deleted_at IS NULL FOR UPDATE',
          [caseId, gaId],
        )
        const deleted = await softDeleteCase(client, gaId, caseId, deletedBy, caseScope)
        if (!deleted || await softDeleteAllCaseRequests(client, gaId, caseId, deletedBy, buildClaimRequestScopeWhere(req)) !== children.rowCount) {
          await client.query('ROLLBACK')
          return res.status(409).json({ message: '발송 중이거나 보존 대상인 청구는 삭제할 수 없습니다.' })
        }
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
      res.json({ ok: true })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/customers/:customerId/insurance-claim/cases', ...claimRequestMw, async (req, res) => {
    try {
      const customerId = parsePositiveInt(req.params.customerId)
      if (customerId == null) return res.status(400).json({ message: '잘못된 고객 ID입니다.' })
      await assertCustomerAccessible(req, pool, customerId)
      const cases = await listCasesByCustomer(pool, req.insuranceClaimGaId, customerId, parseCaseScope(req))
      const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
      const legacy = await listLegacyByCustomerWithoutCase(
        pool,
        req.insuranceClaimGaId,
        customerId,
        buildClaimRequestScopeWhere(req),
      )
      res.json({
        cases,
        legacyRequests: legacy.map((r) => ({ ...r, legacy: true })),
      })
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/companies/availability', ...claimRequestMw, async (req, res) => {
    try {
      const companies = await listActiveCompaniesWithAvailability(pool)
      res.json({ companies })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.put('/insurance-claim/cases/:id/companies', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      if (caseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
      const current = await getCaseScoped(pool, req, caseId)
      if (!current) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      if (!current.editable) return res.status(409).json({ message: '제출 또는 확정된 청구 건은 변경할 수 없습니다.' })
      const rawIds = req.body?.companyIds ?? req.body?.company_ids ?? []
      if (!Array.isArray(rawIds)) return res.status(400).json({ message: '보험회사 목록 형식이 올바르지 않습니다.' })
      const companyIds = [...new Set(rawIds.map((id) => parsePositiveInt(id)).filter((id) => id != null))]
      const notReady = []
      for (const companyId of companyIds) {
        const { ready, reason } = await assessCompanyClaimReadiness(pool, companyId)
        if (!ready) {
          const { rows } = await pool.query(`SELECT company_name FROM insurance_companies WHERE id = $1`, [companyId])
          notReady.push(rows[0]?.company_name ?? `ID ${companyId}`)
        }
      }
      if (notReady.length > 0) {
        return res.status(400).json({
          message: `준비 중인 보험회사는 선택할 수 없습니다: ${notReady.join(', ')}`,
          companies: notReady,
        })
      }
      const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
      const scope = buildClaimRequestScopeWhere(req)
      const existing = await listByCaseId(pool, req.insuranceClaimGaId, caseId, scope)
      const existingByCompany = new Map(existing.map((r) => [r.insuranceCompanyId, r]))
      const selected = new Set(companyIds)
      const insured = current.commonData?.insured ?? {}
      const insuredSnapshot = {
        name: insured.name ?? '',
        ssn: insured.ssn ?? '',
        phone: insured.phone ?? '',
        address: insured.address ?? '',
        job: insured.job ?? '',
      }
      const createdBy = resolveClaimActorUserId(req)
      for (const companyId of companyIds) {
        if (!existingByCompany.has(companyId)) {
          await createCaseLinkedDraft(pool, {
            gaId: req.insuranceClaimGaId,
            customerId: current.customerId,
            insuranceCompanyId: companyId,
            caseId,
            insuredSnapshot,
            claimData: current.commonData?.claimData ?? {},
            paymentData: current.commonData?.paymentData ?? {},
            companyOverrides: {},
            createdBy,
          })
        }
      }
      const toRemove = existing
        .filter((r) => !selected.has(r.insuranceCompanyId))
        .map((r) => r.insuranceCompanyId)
      if (toRemove.length > 0) {
        await softDeleteDraftRequestsForCompanies(pool, req.insuranceClaimGaId, caseId, toRemove, scope)
      }
      let full = await getCaseScoped(pool, req, caseId)
      if (full?.entryType === 'reclaim') {
        await syncReclaimCaseSignatures(pool, full, scope, jwtSecret, parseCaseScope(req))
        full = await getCaseScoped(pool, req, caseId)
      }
      res.json({ case: full })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.patch('/insurance-claim/cases/:id/requests/:requestId/overrides', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      const requestId = parsePositiveInt(req.params.requestId)
      if (caseId == null || requestId == null) {
        return res.status(400).json({ message: '잘못된 ID입니다.' })
      }
      const current = await getCaseScoped(pool, req, caseId)
      if (!current) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      if (!current.editable) return res.status(409).json({ message: '제출 또는 확정된 청구 건은 변경할 수 없습니다.' })
      const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
      const scope = buildClaimRequestScopeWhere(req)
      const request = await getClaimRequestById(pool, req.insuranceClaimGaId, requestId, scope)
      if (!request || request.caseId !== caseId) {
        return res.status(404).json({ message: '청구 요청을 찾을 수 없습니다.' })
      }
      const overrides = {}
      if (req.body?.contractor !== undefined) overrides.contractor = req.body.contractor
      if (req.body?.beneficiary !== undefined) overrides.beneficiary = req.body.beneficiary
      if (req.body?.paymentData !== undefined) overrides.paymentData = req.body.paymentData
      if (req.body?.companySpecificFields !== undefined) {
        overrides.companySpecificFields = req.body.companySpecificFields
      }
      const updated = await updateRequestOverrides(pool, req.insuranceClaimGaId, requestId, overrides, scope)
      let full = await getCaseScoped(pool, req, caseId)
      if (full?.entryType === 'reclaim') {
        await syncReclaimCaseSignatures(pool, full, scope, jwtSecret, parseCaseScope(req))
        full = await getCaseScoped(pool, req, caseId)
      }
      res.json({ case: full, request: updated })
    } catch (error) {
      if (error?.code === 'CLAIM_REQUEST_LOCKED') return res.status(409).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/insurance-claim/cases/:id/reclaim', ...claimRequestMw, async (req, res) => {
    try {
      const sourceCaseId = parsePositiveInt(req.params.id)
      if (sourceCaseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
      const source = await getCaseScoped(pool, req, sourceCaseId)
      if (!source) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const userId = resolveClaimActorUserId(req)
      const storageUserId = resolveClaimStorageUserId(req, source)
      const commonData = buildInitialCommonData({ entryType: 'reclaim', sourceCase: { commonData: source.commonData } })
      const created = await createCase(pool, {
        gaId: req.insuranceClaimGaId,
        customerId: source.customerId,
        createdBy: userId,
        entryType: 'reclaim',
        sourceCaseId,
        commonData,
        attachments: [],
      })
      const finalAttachments = await copyAttachmentsForReclaimCase(source.attachments ?? [], {
        getBuffer: (key) => getClaimRequestAttachmentObject(key),
        putBuffer: (key, buf, contentType) => putClaimRequestAttachmentObject(key, buf, contentType),
        buildKey: (fileName) => buildInsuranceClaimCaseAttachmentKey({ userId: storageUserId, caseId: created.id, fileName }),
      })
      await setCaseAttachments(pool, req.insuranceClaimGaId, created.id, finalAttachments, parseCaseScope(req))
      const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
      const prevRequests = await listByCaseId(pool, req.insuranceClaimGaId, sourceCaseId, buildClaimRequestScopeWhere(req))
      const previousCompanyIds = prevRequests.map(r => r.insuranceCompanyId)
      const scope = buildClaimRequestScopeWhere(req)
      for (const sourceRequest of prevRequests) {
        if (!sourceRequest.insuranceCompanyId) continue
        const { ready } = await assessCompanyClaimReadiness(pool, sourceRequest.insuranceCompanyId)
        if (!ready) continue
        const targetRequest = await createCaseLinkedDraft(pool, {
          gaId: req.insuranceClaimGaId,
          customerId: created.customerId,
          insuranceCompanyId: sourceRequest.insuranceCompanyId,
          caseId: created.id,
          insuredSnapshot: commonData.insured,
          claimData: commonData.claimData,
          paymentData: commonData.paymentData,
          companyOverrides: sourceRequest.companyOverrides,
          createdBy: userId,
        })
        await copyReclaimSignatures({
          pool, sourceCase: source, sourceRequest: {
            ...sourceRequest,
            pdfStale: source.requests?.find(item => item.id === sourceRequest.id)?.pdfStale,
          },
          targetCase: created, targetRequest, scope, jwtSecret,
        })
      }
      const full = await getCaseById(pool, req.insuranceClaimGaId, created.id, parseCaseScope(req))
      res.status(201).json({ case: full, previousCompanyIds })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post('/insurance-claim/requests/:id/reclaim-as-case', ...claimRequestMw, async (req, res) => {
    try {
      const requestId = parsePositiveInt(req.params.id)
      if (requestId == null) return res.status(400).json({ message: '잘못된 청구 ID입니다.' })
      const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
      const scope = buildClaimRequestScopeWhere(req)
      const legacy = await getClaimRequestById(pool, req.insuranceClaimGaId, requestId, scope)
      if (!legacy) return res.status(404).json({ message: '청구 내역을 찾을 수 없습니다.' })
      const userId = resolveClaimActorUserId(req)
      const storageUserId = resolveClaimStorageUserId(req, legacy)
      const commonData = mapLegacyRequestToCommonData(legacy)
      const rawAttachments = mapLegacyRequestToAttachments(legacy)
      const created = await createCase(pool, {
        gaId: req.insuranceClaimGaId,
        customerId: legacy.customerId,
        createdBy: userId,
        entryType: 'reclaim',
        sourceRequestId: requestId,
        commonData,
        attachments: [],
      })
      const finalAttachments = await copyAttachmentsForReclaimCase(rawAttachments, {
        getBuffer: async (key) => {
          if (!key) throw new Error('missing key')
          return getClaimRequestAttachmentObject(key)
        },
        putBuffer: (key, buf, contentType) => putClaimRequestAttachmentObject(key, buf, contentType),
        buildKey: (fileName) => buildInsuranceClaimCaseAttachmentKey({ userId: storageUserId, caseId: created.id, fileName }),
      })
      await setCaseAttachments(pool, req.insuranceClaimGaId, created.id, finalAttachments, parseCaseScope(req))
      if (legacy.insuranceCompanyId) {
        const { ready } = await assessCompanyClaimReadiness(pool, legacy.insuranceCompanyId)
        if (ready) {
          const effective = resolveEffectiveRequestData(commonData, legacy.companyOverrides ?? {})
          const targetRequest = await createCaseLinkedDraft(pool, {
            gaId: req.insuranceClaimGaId,
            customerId: created.customerId,
            insuranceCompanyId: legacy.insuranceCompanyId,
            caseId: created.id,
            insuredSnapshot: effective.insuredSnapshot,
            claimData: effective.claimData,
            paymentData: effective.paymentData,
            companyOverrides: legacy.companyOverrides ?? {},
            createdBy: userId,
          })
          const legacyCaseRow = { ...created, commonData }
          const { buildClaimRequestScopeWhere } = await import('./claimRequestAccessScope.js')
          const scope = buildClaimRequestScopeWhere(req)
          await copyReclaimSignatures({
            pool,
            sourceCase: legacyCaseRow,
            sourceRequest: legacy,
            targetCase: created,
            targetRequest,
            scope,
            jwtSecret,
          })
        }
      }
      const full = await getCaseById(pool, req.insuranceClaimGaId, created.id, parseCaseScope(req))
      res.status(201).json({ case: full, previousCompanyIds: [legacy.insuranceCompanyId] })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.post(
    '/insurance-claim/cases/:id/attachments',
    ...claimRequestMw,
    uploadCaseAttachments.array('files', 20),
    async (req, res) => {
      try {
        const caseId = parsePositiveInt(req.params.id)
        if (caseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
        const current = await getCaseScoped(pool, req, caseId)
        if (!current) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
        if (!current.editable) return res.status(409).json({ message: '제출 또는 확정된 청구 건은 변경할 수 없습니다.' })
        const files = Array.isArray(req.files) ? req.files : []
        if (files.length === 0) return res.status(400).json({ message: '파일을 선택해 주세요.' })
        const userId = resolveClaimStorageUserId(req, current)
        if (!userId) return res.status(500).json({ message: '첨부 파일 저장 사용자 정보를 확인할 수 없습니다.' })

        const filenameEncoding = req.get('X-ONEFC-Filename-Encoding')
        const duplicates = []
        const accepted = []
        for (const file of files) {
          if (isHeicMime(file.mimetype)) {
            return res.status(400).json({ message: 'HEIC 형식은 지원하지 않습니다. JPG로 변환한 뒤 다시 첨부해 주세요.' })
          }
          const buffer = file.buffer
          const validated = validateClaimCaseAttachmentBytes(buffer)
          if (!validated.ok) return res.status(400).json({ message: validated.message })
          const sha256 = createHash('sha256').update(buffer).digest('hex')
          const dup = findDuplicateAttachment(current.attachments, { sha256 })
          const normalizedName = normalizeMultipartClaimAttachmentName(file.originalname, filenameEncoding)
          if (dup) {
            duplicates.push(normalizedName || 'file')
            continue
          }
          const fileName = normalizedName || 'attachment'
          const storageKey = buildInsuranceClaimCaseAttachmentKey({ userId, caseId, fileName })
          const pageCount = await resolveAttachmentPageCount(buffer, validated.contentType)
          await putClaimRequestAttachmentObject(storageKey, buffer, validated.contentType)
          accepted.push({
            id: randomUUID(),
            source: 'upload',
            storageKey,
            fileName,
            contentType: validated.contentType,
            size: buffer.length,
            pageCount,
            rotation: 0,
            sha256,
            addedAt: new Date().toISOString(),
          })
        }
        if (duplicates.length > 0 && accepted.length === 0) {
          return res.status(409).json({
            message: `이미 첨부된 파일입니다: ${duplicates.join(', ')}`,
            duplicates,
          })
        }
        const updated = await appendCaseAttachments(pool, req.insuranceClaimGaId, caseId, accepted, parseCaseScope(req))
        res.status(accepted.length > 0 ? 201 : 409).json({
          case: await enrichCaseRequestsWithPdfStale(pool, updated),
          duplicates,
          added: accepted.length,
        })
      } catch (error) {
        if (error?.code === 'CLAIM_CASE_LOCKED') return res.status(409).json({ message: error.message })
        handleDbError(error, req, res)
      }
    },
  )

  apiRouter.post('/insurance-claim/cases/:id/attachments/import-app', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      if (caseId == null) return res.status(400).json({ message: '잘못된 청구 건 ID입니다.' })
      const current = await getCaseScoped(pool, req, caseId)
      if (!current) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      if (!current.editable) return res.status(409).json({ message: '제출 또는 확정된 청구 건은 변경할 수 없습니다.' })
      if (current.customerId == null) {
        return res.status(400).json({ message: '고객이 연결된 청구 건만 고객앱 파일을 불러올 수 있습니다.' })
      }
      const raw = req.body?.fileIds ?? req.body?.file_ids ?? []
      if (!Array.isArray(raw)) return res.status(400).json({ message: 'fileIds 형식이 올바르지 않습니다.' })
      const userId = String(req.user?.id ?? '')
      const added = []
      const skipped = []
      for (const fileId of new Set(raw.map(parsePositiveInt).filter(id => id != null))) {
        const row = await loadOwnedCustomerAppFile(pool, req.insuranceClaimGaId, userId, current.customerId, fileId)
        if (!row || !String(row.storage_key ?? '').trim()) {
          skipped.push({ fileId, reason: 'not_found' })
          continue
        }
        if (findDuplicateAttachment(current.attachments, { customerFileId: fileId })) {
          skipped.push({ fileId, reason: 'duplicate' })
          continue
        }
        added.push(customerAppAttachment(row))
      }
      const updated = added.length > 0
        ? await updateCaseDraft(pool, req.insuranceClaimGaId, caseId,
          { attachments: [...(current.attachments ?? []), ...added] }, parseCaseScope(req), current)
        : current
      res.json({ case: await enrichCaseRequestsWithPdfStale(pool, updated), added: added.length, skipped })
    } catch (error) {
      if (error?.code === 'CLAIM_CASE_LOCKED') return res.status(409).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/cases/:id/attachments/:attachmentId/file', ...claimRequestMw, async (req, res) => {
    try {
      const caseId = parsePositiveInt(req.params.id)
      const attachmentId = String(req.params.attachmentId ?? '')
      if (caseId == null || !attachmentId) {
        return res.status(400).json({ message: '잘못된 요청입니다.' })
      }
      const current = await getCaseScoped(pool, req, caseId)
      if (!current) return res.status(404).json({ message: '청구 건을 찾을 수 없습니다.' })
      const item = (current.attachments ?? []).find((a) => String(a?.id) === attachmentId)
      if (!item) return res.status(404).json({ message: '첨부 파일을 찾을 수 없습니다.' })
      let buffer
      let contentType = String(item.contentType ?? 'application/octet-stream')
      const fileName = String(item.fileName ?? 'file')
      if (item.source === 'customer_app') {
        const userId = String(req.user?.id ?? '')
        const row = await loadOwnedCustomerAppFile(
          pool,
          req.insuranceClaimGaId,
          userId,
          current.customerId,
          Number(item.customerFileId),
          item.customerClaimRequestId ?? current.customerClaimRequestId,
        )
        if (!row) return res.status(404).json({ message: '고객앱 파일을 찾을 수 없습니다.' })
        contentType = String(row.content_type ?? contentType)
        buffer = await readInsuranceClaimDownloadBuffer({
          storageKey: row.storage_key,
          fileName: row.file_name,
          contentType,
          source: 'customer_app_attachment',
          agentId: userId,
          customerId: Number(row.customer_id),
          requestId: row.request_id,
        })
      } else {
        buffer = await getClaimRequestAttachmentObject(String(item.storageKey))
      }
      res.setHeader('Content-Type', contentType)
      res.setHeader('Content-Disposition', buildContentDisposition(fileName, 'inline'))
      res.setHeader('Cache-Control', 'private, no-store')
      res.end(buffer)
    } catch (error) {
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/customers/:customerId/app-requests', ...claimRequestMw, async (req, res) => {
    try {
      const customerId = parsePositiveInt(req.params.customerId)
      if (customerId == null) return res.status(400).json({ message: '잘못된 고객 ID입니다.' })
      await assertCustomerAccessible(req, pool, customerId)
      const { rows } = await pool.query(
        `
        SELECT r.id, r.title, r.memo, r.status, r.submitted_at
        FROM customer_claim_requests r
        INNER JOIN customers c ON c.id = r.customer_id
        WHERE r.customer_id = $1 AND c.ga_id = $2 AND c.deleted_at IS NULL
          AND COALESCE(c.owner_user_id, c.user_id) = $3
        ORDER BY r.submitted_at DESC, r.id DESC
        LIMIT 100
        `,
        [customerId, req.insuranceClaimGaId, String(req.user?.id ?? '')],
      )
      const out = []
      for (const r of rows) {
        const files = await pool.query(
          `
          SELECT id, file_name, content_type, file_size, uploaded_at
          FROM customer_claim_request_files
          WHERE request_id = $1 AND customer_id = $2
          ORDER BY sort_order ASC, id ASC
          `,
          [r.id, customerId],
        )
        out.push({
          id: Number(r.id),
          title: r.title,
          memo: r.memo,
          status: r.status,
          submittedAt: r.submitted_at,
          files: files.rows.map((f) => ({
            id: Number(f.id),
            fileName: f.file_name,
            contentType: f.content_type,
            fileSize: Number(f.file_size ?? 0),
            uploadedAt: f.uploaded_at,
          })),
        })
      }
      res.json({ requests: out })
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })

  apiRouter.get('/insurance-claim/customers/:customerId/app-files/:fileId', ...claimRequestMw, async (req, res) => {
    try {
      const customerId = parsePositiveInt(req.params.customerId)
      const fileId = parsePositiveInt(req.params.fileId)
      if (customerId == null || fileId == null) {
        return res.status(400).json({ message: '잘못된 요청입니다.' })
      }
      await assertCustomerAccessible(req, pool, customerId)
      const userId = String(req.user?.id ?? '')
      const row = await loadOwnedCustomerAppFile(pool, req.insuranceClaimGaId, userId, customerId, fileId)
      if (!row) return res.status(404).json({ message: '파일을 찾을 수 없습니다.' })
      const contentType = String(row.content_type ?? 'application/octet-stream')
      const buffer = await readInsuranceClaimDownloadBuffer({
        storageKey: row.storage_key,
        fileName: row.file_name,
        contentType,
        source: 'customer_app_attachment',
        agentId: userId,
        customerId,
        requestId: row.request_id,
      })
      res.setHeader('Content-Type', contentType)
      res.setHeader('Content-Disposition', buildContentDisposition(String(row.file_name ?? 'file'), 'inline'))
      res.setHeader('Cache-Control', 'private, no-store')
      res.end(buffer)
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ message: error.message })
      handleDbError(error, req, res)
    }
  })
}
