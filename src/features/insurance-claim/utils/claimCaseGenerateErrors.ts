import { ApiError } from '../../../lib/apiClient'
import type { ClaimGenerateErrorPayload } from '../api/claimCasesApi'

export type ClaimGenerateErrorView =
  | { type: 'generic'; message: string }
  | { type: 'required_missing'; message: string; labels: string[] }
  | { type: 'signature_required'; message: string; roles: string[] }
  | { type: 'signature_stale'; message: string; roles: string[] }
  | { type: 'pdf_overflow'; message: string; fieldLabel: string; fieldKey?: string }

function payloadFromError(error: ApiError): ClaimGenerateErrorPayload {
  const data = error.data
  if (data && typeof data === 'object') {
    return data as ClaimGenerateErrorPayload
  }
  return {}
}

export function mapClaimGenerateError(error: unknown): ClaimGenerateErrorView {
  if (!(error instanceof ApiError)) {
    if (error instanceof Error) return { type: 'generic', message: error.message }
    return { type: 'generic', message: 'PDF 생성에 실패했습니다.' }
  }
  const apiError = error
  const payload = payloadFromError(apiError)
  const code = apiError.code ?? payload.code
  if (code === 'CLAIM_REQUIRED_MISSING') {
    return {
      type: 'required_missing',
      message: apiError.message,
      labels: Array.isArray(payload.labels) ? payload.labels.map(String) : [],
    }
  }
  if (code === 'SIGNATURE_REQUIRED') {
    return {
      type: 'signature_required',
      message: apiError.message,
      roles: Array.isArray(payload.roles) ? payload.roles.map(String) : [],
    }
  }
  if (code === 'SIGNATURE_STALE') {
    return {
      type: 'signature_stale',
      message: apiError.message,
      roles: Array.isArray(payload.roles) ? payload.roles.map(String) : [],
    }
  }
  if (code === 'PDF_TEXT_OVERFLOW') {
    return {
      type: 'pdf_overflow',
      message: apiError.message,
      fieldLabel: String(payload.fieldLabel ?? payload.fieldKey ?? '입력 항목'),
      fieldKey: payload.fieldKey,
    }
  }
  return { type: 'generic', message: apiError.message }
}