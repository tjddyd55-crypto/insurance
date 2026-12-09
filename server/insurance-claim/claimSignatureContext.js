import { createHmac } from 'node:crypto'
import { computeSignedContentHash, resolveEffectiveRequestData } from './claimCaseService.js'
import { resolveClaimSignerPerson } from './claimSignerRoles.js'
import { buildSignatureStatusForRequest, claimSignatureDocumentRevision } from './claimSignatureState.js'
import { getActiveDocumentForCompany, listDocumentFields } from './repository/insuranceClaimCompanyRepo.js'
import { claimFieldRowToDto } from './claimFieldDto.js'

export async function loadRequestSignatureContext(pool, caseRow, request, secret) {
  const common = caseRow.commonData ?? {}
  const overrides = request.companyOverrides ?? {}
  const effective = resolveEffectiveRequestData(common, overrides)
  const documents = await Promise.all(['claim_form', 'consent_form'].map(type =>
    getActiveDocumentForCompany(pool, request.insuranceCompanyId, type)))
  const fields = await Promise.all(documents.map(doc =>
    doc ? listDocumentFields(pool, doc.id).then(rows => rows.map(claimFieldRowToDto)) : []))
  const contentHash = computeSignedContentHash(effective, request.insuranceCompanyId, documents.filter(Boolean).map(doc => doc.id))
  const documentRevision = claimSignatureDocumentRevision(contentHash, documents, fields)
  const requiredSigners = buildSignatureStatusForRequest(common, overrides, effective, ...fields,
    request.signatureData ?? {}, contentHash, documentRevision).map(signer => {
    const person = resolveClaimSignerPerson(common, effective, signer.signedBy ?? signer.role)
    const identity = [caseRow.id, signer.signedBy ?? signer.role, signer.personName, person?.ssn, person?.birthDate, person?.phone]
    return { ...signer, personKey: createHmac('sha256', secret).update(JSON.stringify(identity)).digest('hex') }
  })
  return { contentHash, documentRevision, requiredSigners, documentsReady: documents.every(Boolean), effective }
}

export function claimRemoteBinding(caseId, role, targets, secret) {
  return createHmac('sha256', secret)
    .update(JSON.stringify([caseId, role, [...targets].sort((a, b) => a.id - b.id)]))
    .digest('base64url')
}
