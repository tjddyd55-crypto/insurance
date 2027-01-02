import { deletableCaseSql } from '../claimDeletionPolicy.js'
import { editableCaseSql, isClaimCaseEditable } from '../claimEditPolicy.js'
import { claimPdfSignatureFingerprint } from '../claimPdfInputFingerprint.js'
/** @typedef {{ clause: string, params: unknown[] }} ClaimCaseScope */

function json(value, fallback) {
  return JSON.stringify(value ?? fallback)
}

function rowToCaseDto(row, requests = []) {
  if (!row) return null
  return {
    id: row.id,
    gaId: row.ga_id,
    customerId: row.customer_id,
    createdBy: row.created_by,
    entryType: row.entry_type,
    sourceCaseId: row.source_case_id,
    sourceRequestId: row.source_request_id,
    customerClaimRequestId: row.customer_claim_request_id != null ? Number(row.customer_claim_request_id) : null,
    status: row.status,
    commonData: row.common_data ?? {},
    attachments: row.attachments ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    requests,
    editable: isClaimCaseEditable({ status: row.status, requests }),
    appSubmittedAt: row.app_submitted_at ?? null,
  }
}

function requestSummaryDto(row) {
  const downloadLog = Array.isArray(row.download_log) ? row.download_log : []
  return {
    id: row.id,
    insuranceCompanyId: row.insurance_company_id,
    companyName: row.insurance_company_name ?? null,
    companyType: row.company_type ?? null,
    status: row.status,
    faxStatus: row.fax_status ?? 'not_ready',
    downloadCount: downloadLog.length,
    generated: row.status === 'generated' || row.status === 'downloaded' || row.status === 'fax_ready' || row.status === 'fax_sent',
    companyOverrides: row.company_overrides ?? {},
  }
}

function scopedCaseWhere(scope, gaId, extraClause = '', extraParams = []) {
  const params = [...scope.params, ...extraParams, gaId]
  const gaPh = `$${scope.params.length + extraParams.length + 1}`
  const scopeSql = scope.clause
  const notDeleted = 'k.deleted_at IS NULL'
  if (extraClause) {
    return { sql: `k.ga_id = ${gaPh} AND ${notDeleted} AND (${scopeSql}) AND (${extraClause})`, params }
  }
  return { sql: `k.ga_id = ${gaPh} AND ${notDeleted} AND (${scopeSql})`, params }
}

const SELECT_CASE = `
  SELECT k.*,
         app.submitted_at AS app_submitted_at
  FROM insurance_claim_cases k
  LEFT JOIN customer_claim_requests app ON app.id = k.customer_claim_request_id
`

export async function createCase(pool, input) {
  const { rows } = await pool.query(
    `
    INSERT INTO insurance_claim_cases
      (ga_id, customer_id, created_by, entry_type, source_case_id, source_request_id,
       customer_claim_request_id, status, common_data, attachments)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', CAST($8 AS jsonb), CAST($9 AS jsonb))
    RETURNING *
    `,
    [
      input.gaId,
      input.customerId ?? null,
      input.createdBy ?? null,
      input.entryType ?? 'new',
      input.sourceCaseId ?? null,
      input.sourceRequestId ?? null,
      input.customerClaimRequestId ?? null,
      json(input.commonData, {}),
      json(input.attachments, []),
    ],
  )
  return rowToCaseDto(rows[0], [])
}

export async function getCaseById(pool, gaId, caseId, scope) {
  const p = scope.params.length
  const idPh = `$${p + 1}`
  const { sql, params } = scopedCaseWhere(scope, gaId, `k.id = ${idPh}`, [caseId])
  const { rows } = await pool.query(`${SELECT_CASE} WHERE ${sql} LIMIT 1`, params)
  const caseRow = rows[0]
  if (!caseRow) return null
  const reqRows = await pool.query(
    `
    SELECT r.*, c.company_name AS insurance_company_name, c.company_type
    FROM insurance_claim_requests r
    JOIN insurance_companies c ON c.id = r.insurance_company_id
    WHERE r.case_id = $1 AND r.ga_id = $2 AND r.deleted_at IS NULL
    ORDER BY c.company_name ASC, r.id ASC
    `,
    [caseId, gaId],
  )
  return rowToCaseDto(
    caseRow,
    reqRows.rows.map((r) => ({
      ...requestSummaryDto(r),
      insuredSnapshot: r.insured_snapshot,
      claimData: r.claim_data,
      paymentData: r.payment_data,
      generatedDocumentMetadata: r.generated_document_metadata ?? {},
      pdfSignatureFingerprint: claimPdfSignatureFingerprint(r.signature_data),
      pdfLatestSignatureMs: Math.max(0, ...Object.values(r.signature_data ?? {}).map(entry => Date.parse(entry?.signedAt) || 0)),
      downloadLog: Array.isArray(r.download_log) ? r.download_log : [],
      faxNumber: r.fax_number ?? null,
      faxNumberSource: r.fax_number_source ?? null,
      faxConfirmedAt: r.fax_confirmed_at ?? null,
    })),
  )
}

function unassignedCompanyDraftStatusClause(caseStatus) {
  if (caseStatus === 'draft') {
    return `k.status = 'draft'`
  }
  return `k.status IN ('draft', 'signature_pending', 'ready')`
}

const UNASSIGNED_COMPANY_DRAFT_NOT_EXISTS = `
       AND NOT EXISTS (
         SELECT 1 FROM insurance_claim_requests r WHERE r.ga_id = k.ga_id
           AND r.case_id = k.id AND r.deleted_at IS NULL
       )`

export async function countUnassignedCompanyClaimDrafts(pool, gaId, scope, options = {}) {
  const { sql, params } = scopedCaseWhere(scope, gaId)
  const statusClause = unassignedCompanyDraftStatusClause(options.caseStatus)
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS c
     FROM insurance_claim_cases k
     JOIN customers c ON c.id = k.customer_id AND c.ga_id = k.ga_id
     WHERE ${sql} AND c.deleted_at IS NULL AND ${statusClause}
       ${UNASSIGNED_COMPANY_DRAFT_NOT_EXISTS}`,
    params,
  )
  return Number(rows[0]?.c ?? 0)
}

export async function listUnassignedCompanyClaimDrafts(pool, gaId, scope) {
  const { sql, params } = scopedCaseWhere(scope, gaId)
  const { rows } = await pool.query(
    `SELECT k.id, (${deletableCaseSql}) AS "canDelete", k.customer_id AS "customerId", c.name AS "customerName",
       k.status, k.created_at AS "createdAt", k.updated_at AS "updatedAt",
       k.common_data->'claimData'->>'claimType' AS "claimType",
       LEFT(COALESCE(k.common_data->'claimData'->>'claimDescription',
                     k.common_data->'claimData'->>'description', ''), 80) AS summary,
       CASE WHEN jsonb_typeof(k.attachments) = 'array' THEN jsonb_array_length(k.attachments)
            ELSE 0 END AS "attachmentCount"
     FROM insurance_claim_cases k JOIN customers c ON c.id = k.customer_id AND c.ga_id = k.ga_id
     WHERE ${sql} AND c.deleted_at IS NULL AND ${unassignedCompanyDraftStatusClause()}
       ${UNASSIGNED_COMPANY_DRAFT_NOT_EXISTS}
     ORDER BY k.updated_at DESC, k.id DESC`,
    params,
  )
  return rows
}

export async function listCasesByCustomer(pool, gaId, customerId, scope) {
  const p = scope.params.length
  const custPh = `$${p + 1}`
  const { sql, params } = scopedCaseWhere(scope, gaId, `k.customer_id = ${custPh}`, [customerId])
  const { rows } = await pool.query(
    `${SELECT_CASE} WHERE ${sql} ORDER BY k.created_at DESC, k.id DESC`,
    params,
  )
  const out = []
  for (const row of rows) {
    const { rows: reqRows } = await pool.query(
      `
      SELECT r.*, c.company_name AS insurance_company_name, c.company_type
      FROM insurance_claim_requests r
      JOIN insurance_companies c ON c.id = r.insurance_company_id
      WHERE r.case_id = $1 AND r.ga_id = $2 AND r.deleted_at IS NULL
      ORDER BY r.id ASC
      `,
      [row.id, gaId],
    )
    const attachments = Array.isArray(row.attachments) ? row.attachments : []
    out.push({
      ...rowToCaseDto(row, reqRows.map(requestSummaryDto)),
      attachmentsCount: attachments.length,
      requestSummaries: reqRows.map(requestSummaryDto),
      sourceCaseId: row.source_case_id,
    })
  }
  return out
}

export async function updateCaseDraft(pool, gaId, caseId, patch, scope, expectedCase) {
  const current = expectedCase ?? await getCaseById(pool, gaId, caseId, scope)
  if (!current) return null
  if (!current.editable) {
    const error = new Error('제출 또는 확정된 청구 건은 수정할 수 없습니다.')
    error.code = 'CLAIM_CASE_LOCKED'
    throw error
  }
  const commonData = patch.commonData !== undefined ? patch.commonData : current.commonData
  const attachments = patch.attachments !== undefined ? patch.attachments : current.attachments
  const p = scope.params.length
  const idPh = `$${p + 1}`
  const gaPh = `$${p + 2}`
  const start = p + 3
  const { rows } = await pool.query(
    `UPDATE insurance_claim_cases k SET
       ${patch.transfer ? `customer_id = $${start + 4},` : ''}
       common_data = CAST($${start} AS jsonb),
       attachments = CAST($${start + 1} AS jsonb),
       updated_at = NOW()
     WHERE k.id = ${idPh} AND k.ga_id = ${gaPh} AND k.deleted_at IS NULL
       AND (${editableCaseSql}) AND (${scope.clause})
       AND k.common_data = CAST($${start + 2} AS jsonb)
       AND k.attachments = CAST($${start + 3} AS jsonb)
       ${patch.transfer ? `AND k.customer_id = $${start + 5} AND k.status = 'draft'
         AND k.entry_type IN ('new', 'customer_app', 'reclaim') AND k.created_by = $${start + 6}
         AND EXISTS (SELECT 1 FROM customers target
           JOIN customers previous ON previous.id = k.customer_id
           WHERE target.id = $${start + 4} AND target.ga_id = k.ga_id AND previous.ga_id = k.ga_id
             AND target.deleted_at IS NULL AND previous.deleted_at IS NULL
             AND COALESCE(target.owner_user_id, target.user_id) = k.created_by
             AND COALESCE(previous.owner_user_id, previous.user_id) = k.created_by)
         AND (k.customer_claim_request_id IS NULL OR EXISTS (
           SELECT 1 FROM customer_claim_requests origin JOIN customers sender ON sender.id = origin.customer_id
           WHERE origin.id = k.customer_claim_request_id AND sender.ga_id = k.ga_id AND sender.deleted_at IS NULL
           AND COALESCE(sender.owner_user_id, sender.user_id) = k.created_by))
         AND NOT EXISTS (SELECT 1 FROM insurance_claim_requests r WHERE r.case_id=k.id AND r.deleted_at IS NULL AND r.customer_id IS DISTINCT FROM $${start + 4})` : ''}
     RETURNING *`,
    [...scope.params, caseId, gaId, json(commonData, {}), json(attachments, []), json(current.commonData, {}), json(current.attachments, []),
      ...(patch.transfer ? [patch.transfer.target, patch.transfer.expected, patch.transfer.actor] : [])],
  )
  if (!rows.length) {
    const error = new Error('청구 상태가 변경되어 저장하지 못했습니다.')
    error.code = 'CLAIM_CASE_LOCKED'
    throw error
  }
  return getCaseById(pool, gaId, caseId, scope)
}

export async function softDeleteCase(pool, gaId, caseId, deletedBy, scope) {
  const p = scope.params.length
  const idPh = `$${p + 1}`
  const gaPh = `$${p + 2}`
  const deletedByPh = `$${p + 3}`
  const { rows } = await pool.query(
    `UPDATE insurance_claim_cases k SET deleted_at = NOW(), deleted_by = ${deletedByPh}, updated_at = NOW()
     WHERE k.id = ${idPh} AND k.ga_id = ${gaPh} AND k.deleted_at IS NULL
       AND (${deletableCaseSql}) AND (${scope.clause})
     RETURNING k.id`,
    [...scope.params, caseId, gaId, deletedBy ?? null],
  )
  return rows[0] ? { id: rows[0].id } : null
}

export async function findActiveCaseByCustomerClaimRequestId(pool, gaId, customerClaimRequestId) {
  const { rows } = await pool.query(
    `
    SELECT k.*
    FROM insurance_claim_cases k
    WHERE k.ga_id = $1
      AND k.customer_claim_request_id = $2
      AND k.entry_type = 'customer_app'
      AND k.deleted_at IS NULL
    LIMIT 1
    `,
    [gaId, customerClaimRequestId],
  )
  return rows[0] ? rowToCaseDto(rows[0], []) : null
}

export async function initializeUntouchedCustomerAppAttachments(pool, gaId, id, attachments, scope) {
  const { sql, params } = scopedCaseWhere(scope, gaId, `k.id = $${scope.params.length + 1}`, [id])
  await pool.query(
    `UPDATE insurance_claim_cases k
       SET attachments = CAST($${params.length + 1} AS jsonb), updated_at = NOW()
     WHERE ${sql} AND k.entry_type = 'customer_app' AND k.status = 'draft'
       AND k.updated_at = k.created_at AND k.attachments = '[]'::jsonb
       AND NULLIF(k.common_data->'claimData'->>'claimType', '') IS NULL`,
    [...params, json(attachments, [])],
  )
}

export async function appendCaseAttachments(pool, gaId, caseId, newItems, scope) {
  const current = await getCaseById(pool, gaId, caseId, scope)
  if (!current) return null
  const merged = [...(current.attachments ?? []), ...newItems]
  return updateCaseDraft(pool, gaId, caseId, { attachments: merged }, scope, current)
}

export async function setCaseAttachments(pool, gaId, caseId, attachments, scope) {
  return updateCaseDraft(pool, gaId, caseId, { attachments }, scope)
}

export async function updateCaseStatus(pool, gaId, caseId, status, scope) {
  const p = scope.params.length
  const idPh = `$${p + 1}`
  const gaPh = `$${p + 2}`
  const statusPh = `$${p + 3}`
  await pool.query(
    `UPDATE insurance_claim_cases k SET status = ${statusPh}, updated_at = NOW()
     WHERE k.id = ${idPh} AND k.ga_id = ${gaPh} AND k.deleted_at IS NULL AND (${scope.clause})`,
    [...scope.params, caseId, gaId, status],
  )
  return getCaseById(pool, gaId, caseId, scope)
}