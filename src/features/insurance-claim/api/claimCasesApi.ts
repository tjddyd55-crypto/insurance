import { ApiError, apiRequest, resolveApiUrl } from '../../../lib/apiClient'
import { parseContentDispositionFilename } from '../../../utils/downloadBlobFile'
import type { ClaimDocumentFieldSpec } from './claimRequestsApi'

export type ClaimCaseEntryType = 'new' | 'reclaim' | 'customer_app'

export type ClaimCasePerson = {
  customerId?: number | null
  name: string
  ssn: string
  phone: string
  address?: string
  job?: string
  relationToInsured?: string
  birthDate?: string
  gender?: string
}

export type ClaimCaseCommonData = {
  insured: ClaimCasePerson
  contractorMode: 'same' | 'different'
  contractor: ClaimCasePerson
  beneficiaryMode: 'insured' | 'contractor' | 'custom'
  beneficiary: ClaimCasePerson
  guardianMode?: 'contractor' | 'custom'
  guardianConfirmedAsContractor?: boolean
  guardian?: ClaimCasePerson | null
  guardian2?: ClaimCasePerson | null
  claimant?: ClaimCasePerson | null
  claimData: Record<string, string>
  paymentData: Record<string, string>
  companySpecificFields?: Record<string, string>
}

export type ClaimCaseAttachment = {
  id: string
  source: 'upload' | 'customer_app' | string
  storageKey?: string
  customerFileId?: number
  fileName: string
  contentType: string
  size: number
  pageCount?: number | null
  rotation?: number
  sha256?: string
  addedAt?: string
}

export type ClaimGeneratedDocumentEntry = {
  kind: string
  pageCount?: number | null
  fileName?: string
  label?: string
  storageKey?: string
}

export type ClaimGeneratedDocumentMetadata = {
  generation?: number
  generatedAt?: string
  attachmentIds?: string[]
  signedContentHash?: string | null
  documents?: ClaimGeneratedDocumentEntry[]
  templateVersions?: Array<{
    documentId?: number
    documentType?: string
    updatedAt?: string
    fieldsFingerprint?: string
  }>
}

export type ClaimDownloadLogEntry = {
  kind?: string
  at?: string
  userId?: string
  platform?: string
}

export type ClaimCaseRequestSummary = {
  id: number
  insuranceCompanyId: number
  companyName: string | null
  companyType: string | null
  status: string
  faxStatus: string
  faxNumber?: string | null
  faxNumberSource?: string | null
  faxConfirmedAt?: string | null
  downloadCount: number
  generated: boolean
  pdfStale?: boolean
  companyOverrides: Record<string, unknown>
  insuredSnapshot?: Record<string, string>
  claimData?: Record<string, string>
  paymentData?: Record<string, string>
  generatedDocumentMetadata?: ClaimGeneratedDocumentMetadata
  downloadLog?: ClaimDownloadLogEntry[]
}

export type ClaimPdfLayoutProblem = {
  companyName?: string | null
  documentKind?: 'claim' | 'consent' | string
  fieldKey?: string
  fieldLabel: string
  maxChars: number
  currentChars: number
  message: string
}

export type ClaimLayoutCheckResponse = {
  ok: boolean
  problems: ClaimPdfLayoutProblem[]
}

export type ClaimGenerateErrorPayload = {
  code?: string
  message?: string
  labels?: string[]
  roles?: string[]
  fieldKey?: string
  fieldLabel?: string
  problems?: ClaimPdfLayoutProblem[]
}

export type ClaimFaxPrepResponse = {
  adminFaxNumber: string | null
  source: string | null
  faxNumber: string | null
  confirmedAt: string | null
  faxStatus: string
  guidance: string | null
  contactPhones: Array<{ label: string; phone: string }>
}

export type ClaimCaseRecord = {
  id: number
  gaId: number
  customerId: number | null
  createdBy: string | null
  entryType: ClaimCaseEntryType
  sourceCaseId: number | null
  sourceRequestId: number | null
  customerClaimRequestId: number | null
  editable?: boolean
  status: string
  commonData: ClaimCaseCommonData
  attachments: ClaimCaseAttachment[]
  createdAt: string
  updatedAt: string
  appSubmittedAt: string | null
  requests: ClaimCaseRequestSummary[]
  attachmentsCount?: number
  requestSummaries?: ClaimCaseRequestSummary[]
  legacy?: boolean
}

export type ClaimCompanyAvailability = {
  id: number
  companyName: string
  companyType: string
  faxNumber: string
  logo: string | null
  ready: boolean
  reason: string
}

export type CustomerClaimAppRequestGroup = {
  id: number
  title: string | null
  memo: string | null
  status: string
  submittedAt: string | null
  files: Array<{
    id: number
    fileName: string
    contentType: string
    fileSize: number
    uploadedAt: string | null
  }>
}

export type ClaimCaseListResponse = {
  cases: ClaimCaseRecord[]
  legacyRequests: Array<ClaimCaseRecord | (ClaimCaseRequestSummary & { legacy: true; id: number })>
}

export type ClaimRequestOverridesPatch = {
  contractor?: (Partial<ClaimCasePerson> & { mode?: string }) | null
  beneficiary?: (Partial<ClaimCasePerson> & { mode?: string }) | null
  paymentData?: Record<string, string> | null
  companySpecificFields?: Record<string, string> | null
}

export type ClaimSignatureSignerStatus = {
  role: string
  label: string
  personName: string
  state: 'missing' | 'signed' | 'stale'
  method: string | null
  personKey?: string
  missingSigner?: boolean
  unifiedWithRole?: string
}

export type ClaimSignatureStatusItem = {
  requestId: number
  requiredSigners: ClaimSignatureSignerStatus[]
  documentRevision?: string
  documentsReady?: boolean
  locked?: boolean
}

export type ClaimDocumentKind = 'claim' | 'consent' | 'bundle' | 'full'

function authHeader(token: string): HeadersInit {
  const bearer = token.trim()
  if (!bearer) return {}
  return { Authorization: `Bearer ${bearer}` }
}

export function getNewClaimDraft(token: string, customerId: number) {
  return apiRequest<{ commonData: ClaimCaseCommonData }>(
    `/api/insurance-claim/customers/${customerId}/new-draft`, { token },
  )
}

export async function createClaimCase(
  token: string,
  body: {
    customerId: number
    entryType: 'new' | 'customer_app'
    customerClaimRequestId?: number
  },
) {
  return apiRequest<{ case: ClaimCaseRecord; existing: boolean }>('/api/insurance-claim/cases', {
    method: 'POST',
    token,
    body: JSON.stringify(body),
  })
}

export async function getClaimCase(token: string, caseId: number) {
  return apiRequest<{ case: ClaimCaseRecord }>(`/api/insurance-claim/cases/${caseId}`, { token })
}

export async function patchClaimCase(
  token: string,
  caseId: number,
  body: { commonData?: ClaimCaseCommonData; attachments?: ClaimCaseAttachment[] },
) {
  return apiRequest<{ case: ClaimCaseRecord }>(`/api/insurance-claim/cases/${caseId}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(body),
  })
}

export async function deleteClaimCase(token: string, caseId: number) {
  return apiRequest<{ ok: boolean }>(`/api/insurance-claim/cases/${caseId}`, {
    method: 'DELETE',
    token,
  })
}

export async function listCustomerClaimCases(token: string, customerId: number) {
  return apiRequest<ClaimCaseListResponse>(`/api/customers/${customerId}/insurance-claim/cases`, { token })
}

export async function listClaimCompaniesAvailability(token: string) {
  return apiRequest<{ companies: ClaimCompanyAvailability[] }>('/api/insurance-claim/companies/availability', {
    token,
  })
}

export async function putClaimCaseCompanies(token: string, caseId: number, companyIds: number[]) {
  return apiRequest<{ case: ClaimCaseRecord }>(`/api/insurance-claim/cases/${caseId}/companies`, {
    method: 'PUT',
    token,
    body: JSON.stringify({ companyIds }),
  })
}

export async function patchClaimCaseRequestOverrides(
  token: string,
  caseId: number,
  requestId: number,
  overrides: ClaimRequestOverridesPatch,
) {
  return apiRequest<{ case: ClaimCaseRecord; request: ClaimCaseRequestSummary }>(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/overrides`,
    {
      method: 'PATCH',
      token,
      body: JSON.stringify(overrides),
    },
  )
}

export async function reclaimClaimCase(token: string, sourceCaseId: number) {
  return apiRequest<{ case: ClaimCaseRecord; previousCompanyIds: number[] }>(
    `/api/insurance-claim/cases/${sourceCaseId}/reclaim`,
    { method: 'POST', token },
  )
}

export async function reclaimLegacyRequestAsCase(token: string, requestId: number) {
  return apiRequest<{ case: ClaimCaseRecord; previousCompanyIds: number[] }>(
    `/api/insurance-claim/requests/${requestId}/reclaim-as-case`,
    { method: 'POST', token },
  )
}

export async function uploadClaimCaseAttachments(token: string, caseId: number, files: File[]) {
  const form = new FormData()
  for (const file of files) {
    form.append('files', file)
  }
  const response = await fetch(resolveApiUrl(`/api/insurance-claim/cases/${caseId}/attachments`), {
    method: 'POST',
    headers: authHeader(token),
    body: form,
  })
  const payload = (await response.json().catch(() => ({}))) as {
    case?: ClaimCaseRecord
    message?: string
    duplicates?: string[]
    added?: number
  }
  if (!response.ok || !payload.case) {
    throw new Error(payload.message ?? '첨부 업로드에 실패했습니다.')
  }
  return payload
}

export async function importClaimCaseAppAttachments(token: string, caseId: number, fileIds: number[]) {
  return apiRequest<{ case: ClaimCaseRecord; added: number; skipped: { fileId: number; reason: string }[] }>(
    `/api/insurance-claim/cases/${caseId}/attachments/import-app`,
    {
      method: 'POST',
      token,
      body: JSON.stringify({ fileIds }),
    },
  )
}

export function buildClaimCaseAttachmentFileUrl(caseId: number, attachmentId: string) {
  return resolveApiUrl(`/api/insurance-claim/cases/${caseId}/attachments/${encodeURIComponent(attachmentId)}/file`)
}

export async function fetchClaimCaseAttachmentBlob(
  token: string,
  caseId: number,
  attachmentId: string,
): Promise<Blob> {
  const response = await fetch(buildClaimCaseAttachmentFileUrl(caseId, attachmentId), {
    headers: authHeader(token),
  })
  if (!response.ok) {
    throw new Error('첨부 파일을 불러오지 못했습니다.')
  }
  return response.blob()
}

export async function patchClaimCaseAttachments(
  token: string,
  caseId: number,
  attachments: ClaimCaseAttachment[],
) {
  return patchClaimCase(token, caseId, { attachments })
}

export async function listCustomerClaimAppRequests(token: string, customerId: number) {
  return apiRequest<{ requests: CustomerClaimAppRequestGroup[] }>(
    `/api/insurance-claim/customers/${customerId}/app-requests`,
    { token },
  )
}

export function buildCustomerClaimAppFileUrl(customerId: number, fileId: number) {
  return resolveApiUrl(`/api/insurance-claim/customers/${customerId}/app-files/${fileId}`)
}

export async function fetchCustomerClaimAppFileBlob(token: string, customerId: number, fileId: number): Promise<Blob> {
  const response = await fetch(buildCustomerClaimAppFileUrl(customerId, fileId), {
    headers: authHeader(token),
  })
  if (!response.ok) {
    throw new Error('고객앱 파일을 불러오지 못했습니다.')
  }
  return response.blob()
}

export async function postClaimCaseInPersonSignature(
  token: string,
  caseId: number,
  requestId: number,
  role: string,
  file: File | Blob,
  options?: {
    signerName?: string
    documentRevision?: string
    personKey?: string
    consentConfirmed?: boolean
    unifiedGuardianConsent?: boolean
  },
) {
  const form = new FormData()
  const uploadFile =
    file instanceof File ? file : new File([file], 'signature.png', { type: 'image/png' })
  form.append('file', uploadFile)
  form.append('role', role)
  form.append('method', 'in_person')
  if (options?.signerName) form.append('signerName', options.signerName)
  if (options?.documentRevision && options.personKey) {
    form.append('documentRevision', options.documentRevision)
    form.append('personKey', options.personKey)
    if (options.consentConfirmed) form.append('consentConfirmed', 'true')
    if (options.unifiedGuardianConsent) form.append('unifiedGuardianConsent', 'true')
  }
  const response = await fetch(
    resolveApiUrl(`/api/insurance-claim/cases/${caseId}/requests/${requestId}/signatures`),
    {
      method: 'POST',
      headers: authHeader(token),
      body: form,
    },
  )
  const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string }
  if (!response.ok || !payload.ok) {
    throw new Error(payload.message ?? '서명 저장에 실패했습니다.')
  }
  return payload
}

export async function deleteClaimCaseSignature(
  token: string,
  caseId: number,
  requestId: number,
  role: string,
) {
  const query = new URLSearchParams({ role })
  return apiRequest<{ request: ClaimCaseRequestSummary }>(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/signatures?${query}`,
    { method: 'DELETE', token },
  )
}

export async function getClaimCaseSignatureStatus(token: string, caseId: number) {
  return apiRequest<{ requests: ClaimSignatureStatusItem[] }>(
    `/api/insurance-claim/cases/${caseId}/signature-status`,
    { token },
  )
}

export async function fetchClaimCaseSignatureImageBlob(
  token: string,
  caseId: number,
  requestId: number,
  role: string,
): Promise<Blob> {
  const query = new URLSearchParams({ role })
  const response = await fetch(
    resolveApiUrl(`/api/insurance-claim/cases/${caseId}/requests/${requestId}/signatures/image?${query}`),
    { headers: authHeader(token) },
  )
  if (!response.ok) {
    throw new Error('저장된 서명을 불러오지 못했습니다.')
  }
  return response.blob()
}

export async function createClaimCaseSignLink(
  token: string,
  caseId: number,
  body: { role: string; requestIds?: number[] },
) {
  return apiRequest<{ url: string; expiresAt: string }>(`/api/insurance-claim/cases/${caseId}/sign-links`, {
    method: 'POST',
    token,
    body: JSON.stringify(body),
  })
}

export async function fetchClaimCaseLayoutCheck(token: string, caseId: number) {
  return apiRequest<ClaimLayoutCheckResponse>(`/api/insurance-claim/cases/${caseId}/layout-check`, {
    token,
  })
}

export async function generateClaimCaseDocuments(
  token: string,
  caseId: number,
  requestIds?: number[],
) {
  const response = await fetch(resolveApiUrl(`/api/insurance-claim/cases/${caseId}/generate`), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader(token),
    },
    body: JSON.stringify(requestIds?.length ? { requestIds } : {}),
  })
  const payload = (await response.json().catch(() => ({}))) as {
    case?: ClaimCaseRecord
    requests?: ClaimCaseRequestSummary[]
    message?: string
    code?: string
    labels?: string[]
    roles?: string[]
    fieldKey?: string
    fieldLabel?: string
    problems?: ClaimPdfLayoutProblem[]
  }
  if (!response.ok) {
    throw new ApiError(payload.message ?? 'PDF 생성에 실패했습니다.', response.status, {
      code: payload.code,
      data: {
        labels: payload.labels,
        roles: payload.roles,
        fieldKey: payload.fieldKey,
        fieldLabel: payload.fieldLabel,
        problems: payload.problems,
      } satisfies ClaimGenerateErrorPayload,
    })
  }
  return payload as { case: ClaimCaseRecord; requests: ClaimCaseRequestSummary[] }
}

export type ClaimUnsignedPreviewKind = 'claim' | 'consent'

export function buildClaimCaseUnsignedPreviewUrl(
  caseId: number,
  requestId: number,
  kind: ClaimUnsignedPreviewKind,
) {
  return resolveApiUrl(`/api/insurance-claim/cases/${caseId}/requests/${requestId}/preview/${kind}`)
}

export function buildClaimCaseUnsignedPreviewFetcher(
  token: string,
  caseId: number,
  requestId: number,
  kind: ClaimUnsignedPreviewKind,
): () => Promise<Blob> {
  return async () => {
    const response = await fetch(buildClaimCaseUnsignedPreviewUrl(caseId, requestId, kind), {
      headers: authHeader(token),
    })
    if (!response.ok) {
      let message = '문서 미리보기를 불러오지 못했습니다.'
      try {
        const payload = (await response.json()) as { message?: string }
        if (payload.message?.trim()) message = payload.message.trim()
      } catch {
        // ignore
      }
      throw new Error(message)
    }
    return response.blob()
  }
}

export function buildClaimCaseDocumentDownloadUrl(
  caseId: number,
  requestId: number,
  kind: ClaimDocumentKind,
  disposition: 'attachment' | 'inline' = 'attachment',
) {
  const query = new URLSearchParams({ disposition })
  return resolveApiUrl(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/documents/${kind}?${query}`,
  )
}

export async function downloadClaimCaseDocument(
  token: string,
  caseId: number,
  requestId: number,
  kind: ClaimDocumentKind,
): Promise<{ blob: Blob; fileName: string }> {
  const response = await fetch(buildClaimCaseDocumentDownloadUrl(caseId, requestId, kind), {
    headers: authHeader(token),
  })
  if (!response.ok) {
    let message = '문서 다운로드에 실패했습니다.'
    try {
      const payload = (await response.json()) as { message?: string }
      if (payload.message?.trim()) message = payload.message.trim()
    } catch {
      // ignore
    }
    throw new Error(message)
  }
  const blob = await response.blob()
  const fileName =
    parseContentDispositionFilename(response.headers.get('Content-Disposition')) ?? `${kind}.pdf`
  return { blob, fileName }
}

export async function getClaimCaseDocumentLink(
  token: string,
  caseId: number,
  requestId: number,
  kind: ClaimDocumentKind,
) {
  return apiRequest<{ url: string; expiresInSeconds: number }>(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/documents/${kind}/link`,
    { token },
  )
}

export async function postClaimCaseResendSame(token: string, caseId: number, requestId: number) {
  return apiRequest<{ ok: boolean; case: ClaimCaseRecord; request: ClaimCaseRequestSummary }>(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/resend-same`,
    { method: 'POST', token },
  )
}

export async function getClaimCaseRequestFax(token: string, caseId: number, requestId: number) {
  return apiRequest<ClaimFaxPrepResponse>(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/fax`,
    { token },
  )
}

export async function patchClaimCaseRequestFax(
  token: string,
  caseId: number,
  requestId: number,
  body: { faxNumber: string; confirmed?: boolean },
) {
  return apiRequest<{ request: ClaimCaseRequestSummary }>(
    `/api/insurance-claim/cases/${caseId}/requests/${requestId}/fax`,
    {
      method: 'PATCH',
      token,
      body: JSON.stringify(body),
    },
  )
}

/** 템플릿 필드 조회는 기존 회사 문서 API 재사용 (case wizard info 단계) */
export type { ClaimDocumentFieldSpec }
export function changeClaimInsured(token: string, id: number, copy: boolean, expectedCustomerId: number, insuredCustomerId: number, commonData: ClaimCaseCommonData, companyIds: number[]) {
  return apiRequest<{ case: ClaimCaseRecord }>(`/api/insurance-claim/cases/${id}/${copy ? 'copy-insured' : 'insured'}`, {
    method: copy ? 'POST' : 'PATCH', token, body: JSON.stringify({expectedCustomerId, insuredCustomerId, commonData, companyIds}),
  })
}
