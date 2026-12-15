import { assertAllTextLayoutsWithEmbeddedFontDetailed } from '../pdf-engine/renderer/pdfTextLayout.js'
import {
  getActiveDocumentForCompany,
  listDocumentFields,
} from './repository/insuranceClaimCompanyRepo.js'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import { resolveConsentFormTargets } from './consentFormGeneration.js'
import { claimFieldRowToDto } from './claimFieldDto.js'
import { buildStampRequestFromCase } from './claimCaseGenerateService.js'

function resolveCompanyDisplayName(request) {
  return String(request.companyName ?? request.insuranceCompanyName ?? '').trim() || '보험사'
}

/**
 * @param {import('pg').Pool} pool
 * @param {object} caseRow
 * @param {object} request
 * @returns {Promise<{ ok: boolean, problems: object[] }>}
 */
export async function layoutCheckSingleClaimRequest(pool, caseRow, request) {
  const stampRequest = buildStampRequestFromCase(caseRow, request)
  const companyName = resolveCompanyDisplayName(request)
  /** @type {object[]} */
  const problems = []

  const claimDocument = await getActiveDocumentForCompany(pool, request.insuranceCompanyId, 'claim_form')
  const consentDocument = await getActiveDocumentForCompany(pool, request.insuranceCompanyId, 'consent_form')
  if (!claimDocument || !consentDocument) {
    return { ok: true, problems: [] }
  }

  const claimFields = (await listDocumentFields(pool, claimDocument.id)).map(claimFieldRowToDto)
  const consentFields = (await listDocumentFields(pool, consentDocument.id)).map(claimFieldRowToDto)

  const claimPayload = await buildInsuranceClaimStampPayload(claimFields, stampRequest, 'claim_form')
  const claimLayout = await assertAllTextLayoutsWithEmbeddedFontDetailed(claimFields, claimPayload.values, {}, {
    documentKind: 'claim',
    companyName,
  })
  if (!claimLayout.ok) {
    problems.push(...claimLayout.problems)
  }

  for (const target of resolveConsentFormTargets(stampRequest)) {
    const consentPayload = await buildInsuranceClaimStampPayload(consentFields, stampRequest, 'consent_form', {
      consentTarget: target.consentTarget,
    })
    const consentLayout = await assertAllTextLayoutsWithEmbeddedFontDetailed(
      consentFields,
      consentPayload.values,
      {},
      { documentKind: 'consent', companyName },
    )
    if (!consentLayout.ok) {
      problems.push(...consentLayout.problems)
    }
  }

  return { ok: problems.length === 0, problems }
}

/**
 * @param {import('pg').Pool} pool
 * @param {object} caseRow
 * @param {object[]} requests
 */
export async function layoutCheckClaimCase(pool, caseRow, requests) {
  /** @type {object[]} */
  const problems = []
  for (const request of requests) {
    const result = await layoutCheckSingleClaimRequest(pool, caseRow, request)
    if (!result.ok) {
      problems.push(...result.problems)
    }
  }
  return { ok: problems.length === 0, problems }
}