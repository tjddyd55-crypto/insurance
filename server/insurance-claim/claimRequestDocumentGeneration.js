import { claimPdfAttachmentFingerprint, claimPdfSignatureFingerprint } from './claimPdfInputFingerprint.js'
import { createHash } from 'node:crypto'
import { mergePdfUploadBuffers } from '../pdf-engine/pdf/mergePdfBuffers.js'
import { stampPdf } from '../pdf-engine/renderer/stampPdf.js'
import { assertAllTextLayoutsWithEmbeddedFontDetailed } from '../pdf-engine/renderer/pdfTextLayout.js'
import { PDFDocument } from 'pdf-lib'
import {
  getActiveDocumentForCompany,
  listDocumentFields,
  listCompanyDocuments,
} from './repository/insuranceClaimCompanyRepo.js'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import {
  buildGeneratedDocumentMetadataEntry,
  resolveConsentFormTargets,
} from './consentFormGeneration.js'
import {
  buildClaimRequestGeneratedDocumentStorageKey,
  getClaimDocumentObject,
  putClaimDocumentObject,
} from './storage/claimDocumentStorage.js'
import { claimFieldRowToDto } from './claimFieldDto.js'
import { buildClaimGeneratedDownloadFileName } from './claimGeneratedDownloadNames.js'
import { buildAttachmentsPdfBuffer } from './claimAttachmentPagesPdf.js'
import { findMissingRequiredFields } from './claimRequiredFieldValidation.js'
import { computeSignedContentHash } from './claimCaseService.js'
import { validateSignaturesForGenerate, claimSignatureDocumentRevision } from './claimSignatureState.js'

function stableFieldsFingerprint(fields) {
  const payload = (fields ?? []).map((f) => ({
    fieldKey: f.fieldKey,
    fieldType: f.fieldType,
    required: f.required,
    orderIndex: f.orderIndex,
  }))
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex')
}

async function pdfPageCount(buffer) {
  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true })
  return doc.getPageCount()
}

/**
 * 단일 request PDF 생성(청구서·동의서·bundle·full). 레거시 generate 라우트와 case generate 공유.
 *
 * @param {object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {object} deps.request DB request DTO + effective snapshots + signatureData
 * @param {string|number} deps.storageUserId
 * @param {object[]} [deps.caseAttachments]
 * @param {(attachment: object) => Promise<Buffer|null>} [deps.readCaseAttachment]
 * @param {boolean} [deps.includeSignatures]
 * @param {boolean} [deps.persist]
 * @param {number} [deps.generation]
 */
export async function generateClaimRequestDocuments(deps) {
  const {
    pool,
    request,
    storageUserId,
    caseAttachments = [],
    readCaseAttachment = async () => null,
    includeSignatures = true,
    persist = true,
    generation = 1,
  } = deps

  const requestForStamp = {
    ...request,
    _claimStorageUserId: storageUserId,
    signatureData: includeSignatures ? (request.signatureData ?? {}) : {},
  }

  const claimDataForPlanner =
    requestForStamp.claimData ??
    requestForStamp._caseCommon?.claimData ??
    request.claimData ??
  {}
  const plannerNotifyTarget =
    claimDataForPlanner.notifyTarget === 'planner' || claimDataForPlanner.notify_target === 'planner'
  if (plannerNotifyTarget && !requestForStamp.plannerSnapshot && pool?.query && storageUserId) {
    try {
      const { rows } = await pool.query(
        `SELECT
          COALESCE(NULLIF(TRIM(display_name), ''), NULLIF(TRIM(name), ''), username, '') AS name,
          COALESCE(NULLIF(TRIM(phone_number), ''), '') AS phone
        FROM users
        WHERE id = $1
        LIMIT 1`,
        [storageUserId],
      )
      const row = rows[0]
      if (row) {
        requestForStamp.plannerSnapshot = {
          name: String(row.name ?? ''),
          phone: String(row.phone ?? ''),
        }
      }
    } catch {
      // mock pool·조회 실패 시 기존 흐름 유지
    }
  }

  const claimDocument = await getActiveDocumentForCompany(pool, request.insuranceCompanyId, 'claim_form')
  if (!claimDocument) {
    return { ok: false, httpStatus: 400, code: 'CLAIM_FORM_MISSING', message: '청구서 PDF 설정이 필요합니다.' }
  }
  const consentDocument = await getActiveDocumentForCompany(pool, request.insuranceCompanyId, 'consent_form')
  if (!consentDocument) {
    return { ok: false, httpStatus: 400, code: 'CONSENT_FORM_MISSING', message: '동의서 PDF 설정이 필요합니다.' }
  }

  const claimFields = (await listDocumentFields(pool, claimDocument.id)).map(claimFieldRowToDto)
  const consentFields = (await listDocumentFields(pool, consentDocument.id)).map(claimFieldRowToDto)

  const missingClaim = findMissingRequiredFields(claimFields, requestForStamp, 'claim_form')
  if (missingClaim.length > 0) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'CLAIM_REQUIRED_MISSING',
      message: '필수 항목을 입력해 주세요.',
      labels: missingClaim,
    }
  }

  const documentIds = [claimDocument.id, consentDocument.id]
  if (includeSignatures) {
    const sigCheck = validateSignaturesForGenerate(
      request._caseCommon ?? {},
      request.companyOverrides ?? {},
      requestForStamp,
      claimFields,
      consentFields,
      request.signatureData ?? {},
      request.insuranceCompanyId,
      documentIds,
      claimSignatureDocumentRevision(
        computeSignedContentHash(requestForStamp, request.insuranceCompanyId, documentIds),
        [claimDocument, consentDocument], [claimFields, consentFields],
      ),
      request._caseCommon == null,
    )
    if (!sigCheck.ok) {
      return { ok: false, httpStatus: 400, ...sigCheck }
    }
    requestForStamp._signedContentHash = sigCheck.contentHash
  }

  const companyName = request.insuranceCompanyName ?? request.companyName ?? ''
  const claimPayload = await buildInsuranceClaimStampPayload(claimFields, requestForStamp, 'claim_form')
  /** @type {object[]} */
  const layoutProblems = []
  const claimLayout = await assertAllTextLayoutsWithEmbeddedFontDetailed(claimFields, claimPayload.values, {}, {
    documentKind: 'claim',
    companyName,
  })
  if (!claimLayout.ok) {
    layoutProblems.push(...claimLayout.problems)
  }

  /** @type {Array<{ target: object, consentPayload: object }>} */
  const consentStampJobs = []
  const consentTemplate = await getClaimDocumentObject(consentDocument.storageKey)

  for (const target of resolveConsentFormTargets(requestForStamp)) {
    const missingConsent = findMissingRequiredFields(
      consentFields,
      requestForStamp,
      'consent_form',
      target.consentTarget,
    )
    if (missingConsent.length > 0) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'CLAIM_REQUIRED_MISSING',
        message: '필수 항목을 입력해 주세요.',
        labels: missingConsent,
      }
    }
    const consentPayload = await buildInsuranceClaimStampPayload(consentFields, requestForStamp, 'consent_form', {
      consentTarget: target.consentTarget,
    })
    const consentLayout = await assertAllTextLayoutsWithEmbeddedFontDetailed(consentFields, consentPayload.values, {}, {
      documentKind: 'consent',
      companyName,
    })
    if (!consentLayout.ok) {
      layoutProblems.push(...consentLayout.problems)
    }
    consentStampJobs.push({ target, consentPayload })
  }

  if (layoutProblems.length > 0) {
    const first = layoutProblems[0]
    return {
      ok: false,
      httpStatus: 400,
      code: 'PDF_TEXT_OVERFLOW',
      message: first.message ?? '입력값이 허용된 영역을 초과했습니다.',
      fieldKey: first.fieldKey,
      fieldLabel: first.fieldLabel,
      problems: layoutProblems,
    }
  }

  const claimRendered = await stampPdf(
    await getClaimDocumentObject(claimDocument.storageKey),
    claimFields,
    claimPayload.values,
    claimPayload.signaturePngByFieldKey,
  )

  /** @type {Buffer[]} */
  const consentBuffers = []
  /** @type {Array<Record<string, unknown>>} */
  const consentMetaEntries = []
  for (const { target, consentPayload } of consentStampJobs) {
    const consentRendered = await stampPdf(
      consentTemplate,
      consentFields,
      consentPayload.values,
      consentPayload.signaturePngByFieldKey,
    )
    consentBuffers.push(consentRendered)
    consentMetaEntries.push({ buffer: consentRendered, target })
  }

  const consentMerged =
    consentBuffers.length === 1
      ? consentBuffers[0]
      : (
          await mergePdfUploadBuffers(
            consentBuffers.map((buffer, index) => ({ buffer, fileName: `consent-${index}.pdf` })),
          )
        ).mergedBuffer
  const bundleBuffer = (
    await mergePdfUploadBuffers([
      { buffer: claimRendered, fileName: 'claim.pdf' },
      { buffer: consentMerged, fileName: 'consent.pdf' },
    ])
  ).mergedBuffer

  const extraDocs = await listCompanyDocuments(pool, request.insuranceCompanyId)
  /** @type {Buffer[]} */
  const extraBuffers = []
  for (const doc of extraDocs ?? []) {
    const type = String(doc.documentType ?? '')
    if (type !== 'extra_form' || !doc.isActive) continue
    try {
      extraBuffers.push(await getClaimDocumentObject(doc.storageKey))
    } catch {
      /* skip */
    }
  }

  const { buffer: attachmentsPdf, failed: failedAttachments } = await buildAttachmentsPdfBuffer(
    caseAttachments,
    readCaseAttachment,
  )
  if (failedAttachments?.length) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'ATTACHMENT_UNREADABLE',
      message: `첨부자료를 PDF로 변환하지 못했습니다: ${failedAttachments.join(', ')}. 파일을 다시 첨부해 주세요.`,
    }
  }
  /** @type {Buffer[]} */
  const fullParts = [claimRendered, consentMerged, ...extraBuffers]
  if (attachmentsPdf?.length) {
    fullParts.push(attachmentsPdf)
  }
  const fullBuffer = (
    await mergePdfUploadBuffers(
      fullParts.map((buffer, index) => ({ buffer, fileName: `part-${index}.pdf` })),
    )
  ).mergedBuffer

  const customerName = request.insuredSnapshot?.name ?? ''
  const generatedAt = new Date().toISOString()

  const claimStorageKey = persist
    ? buildClaimRequestGeneratedDocumentStorageKey({
        userId: storageUserId,
        claimRequestId: request.id,
        documentType: 'claim_form',
        generation,
      })
    : null
  const consentStorageKey = persist
    ? buildClaimRequestGeneratedDocumentStorageKey({
        userId: storageUserId,
        claimRequestId: request.id,
        documentType: 'consent_form',
        generation,
      })
    : null
  const bundleStorageKey = persist
    ? buildClaimRequestGeneratedDocumentStorageKey({
        userId: storageUserId,
        claimRequestId: request.id,
        documentType: 'bundle',
        generation,
      })
    : null
  const fullStorageKey = persist
    ? buildClaimRequestGeneratedDocumentStorageKey({
        userId: storageUserId,
        claimRequestId: request.id,
        documentType: 'full',
        generation,
      })
    : null

  if (persist) {
    await putClaimDocumentObject(claimStorageKey, claimRendered)
    await putClaimDocumentObject(consentStorageKey, consentMerged)
    await putClaimDocumentObject(bundleStorageKey, bundleBuffer)
    await putClaimDocumentObject(fullStorageKey, fullBuffer)
  }

  const claimPages = await pdfPageCount(claimRendered)
  const consentPages = await pdfPageCount(consentMerged)
  const bundlePages = await pdfPageCount(bundleBuffer)
  const fullPages = await pdfPageCount(fullBuffer)

  const documents = [
    {
      kind: 'claim',
      ...buildGeneratedDocumentMetadataEntry('claim_form', '청구서', claimStorageKey ?? 'preview'),
      storageKey: claimStorageKey,
      pageCount: claimPages,
      fileName: buildClaimGeneratedDownloadFileName(customerName, companyName, 'claim', generatedAt),
      previewBuffer: persist ? undefined : claimRendered,
    },
    {
      kind: 'consent',
      ...buildGeneratedDocumentMetadataEntry('consent_form', '동의서', consentStorageKey),
      storageKey: consentStorageKey,
      pageCount: consentPages,
      fileName: buildClaimGeneratedDownloadFileName(customerName, companyName, 'consent', generatedAt),
      previewBuffer: persist ? undefined : consentMerged,
    },
    {
      kind: 'bundle',
      type: 'bundle',
      label: '청구서+동의서',
      storageKey: bundleStorageKey,
      pageCount: bundlePages,
      fileName: buildClaimGeneratedDownloadFileName(customerName, companyName, 'bundle', generatedAt),
    },
    {
      kind: 'full',
      type: 'full',
      label: '전체서류',
      storageKey: fullStorageKey,
      pageCount: fullPages,
      fileName: buildClaimGeneratedDownloadFileName(customerName, companyName, 'full', request._caseCreatedAt ?? generatedAt),
    },
  ]

  const templateVersions = [
    {
      documentId: claimDocument.id,
      documentType: 'claim_form',
      storageKey: claimDocument.storageKey,
      updatedAt: claimDocument.updatedAt ?? claimDocument.updated_at,
      fieldsFingerprint: stableFieldsFingerprint(claimFields),
    },
    {
      documentId: consentDocument.id,
      documentType: 'consent_form',
      storageKey: consentDocument.storageKey,
      updatedAt: consentDocument.updatedAt ?? consentDocument.updated_at,
      fieldsFingerprint: stableFieldsFingerprint(consentFields),
    },
  ]

  const attachmentsSnapshot = (caseAttachments ?? []).map((a) => ({
    id: a.id,
    fileName: a.fileName,
    pageCount: a.pageCount ?? null,
    source: a.source,
  }))

  return {
    ok: true,
    metadata: {
      generation,
      generatedAt,
      documents,
      templateVersions,
      attachmentsSnapshot,
      attachmentFingerprint: claimPdfAttachmentFingerprint(caseAttachments),
      signatureFingerprint: claimPdfSignatureFingerprint(request.signatureData),
      attachmentIds: (caseAttachments ?? []).map((a) => a.id).filter((id) => id != null),
      signedContentHash: requestForStamp._signedContentHash ?? null,
    },
    consentMetaEntries,
  }
}