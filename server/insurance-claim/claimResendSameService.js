/**
 * 단순 재발송(resend-same): 이전에 생성·서명된 PDF 저장본만 재참조한다.
 * 서명 PNG·contentHash 재사용은 이 경로에서만 허용된다(새 case·새 request 행).
 */
import { createCase } from './repository/insuranceClaimCaseRepo.js'
import { createResendSameRequest } from './repository/insuranceClaimRequestRepo.js'
import { resolveEffectiveRequestData } from './claimCaseService.js'

/**
 * @param {object} deps
 */
export async function createResendSameCaseAndRequest(deps) {
  const {
    pool,
    gaId,
    scope,
    caseScope,
    sourceCase,
    sourceRequest,
    userId,
    createdBy,
  } = deps

  if (sourceRequest.status !== 'generated' && sourceRequest.status !== 'downloaded') {
    return { ok: false, httpStatus: 409, message: '생성 완료된 청구만 단순 재발송할 수 있습니다.' }
  }
  const meta = sourceRequest.generatedDocumentMetadata ?? {}
  const current = sourceCase.requests?.find(request => request.id === sourceRequest.id)
  if (current?.pdfStale) {
    return { ok: false, httpStatus: 409, message: '청구 내용이 변경되었습니다. PDF를 다시 생성해 주세요.' }
  }
  if (!meta.documents?.some(document => (document.kind === 'full' || document.type === 'full') && document.storageKey)) {
    return { ok: false, httpStatus: 409, message: '저장된 PDF가 없습니다.' }
  }

  const newCase = await createCase(pool, {
    gaId,
    customerId: sourceCase.customerId,
    createdBy,
    entryType: 'reclaim',
    sourceCaseId: sourceCase.id,
    commonData: sourceCase.commonData,
    attachments: sourceCase.attachments ?? [],
  })

  const effective = resolveEffectiveRequestData(
    sourceCase.commonData ?? {},
    sourceRequest.companyOverrides ?? {},
  )

  const newRequest = await createResendSameRequest(
    pool,
    {
      gaId,
      customerId: sourceCase.customerId,
      insuranceCompanyId: sourceRequest.insuranceCompanyId,
      caseId: newCase.id,
      insuredSnapshot: effective.insuredSnapshot,
      contractorSnapshot: effective.contractorSnapshot,
      contractorSameAsInsured: effective.contractorSameAsInsured,
      claimData: effective.claimData,
      paymentData: effective.paymentData,
      signatureData: sourceRequest.signatureData ?? {},
      companyOverrides: sourceRequest.companyOverrides ?? {},
      generatedDocumentMetadata: {
        ...meta,
        resendOfRequestId: sourceRequest.id,
        resendReusedStorage: true,
      },
      signedContentHash: sourceRequest.signedContentHash,
      resendOfRequestId: sourceRequest.id,
      createdBy,
    },
    scope,
  )

  return { ok: true, case: newCase, request: newRequest }
}