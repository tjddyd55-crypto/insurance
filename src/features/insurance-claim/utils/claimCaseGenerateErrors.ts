import { ApiError } from '../../../lib/apiClient'
import type { ClaimGenerateErrorPayload, ClaimPdfLayoutProblem } from '../api/claimCasesApi'

export type { ClaimPdfLayoutProblem }

export type ClaimGenerateErrorView =
  | { type: 'generic'; message: string }
  | { type: 'required_missing'; message: string; labels: string[] }
  | { type: 'signature_required'; message: string; roles: string[] }
  | { type: 'signature_stale'; message: string; roles: string[] }
  | {
      type: 'pdf_overflow'
      message: string
      fieldLabel: string
      fieldKey?: string
      problems: ClaimPdfLayoutProblem[]
    }

function payloadFromError(error: ApiError): ClaimGenerateErrorPayload {
  const data = error.data
  if (data && typeof data === 'object') {
    return data as ClaimGenerateErrorPayload
  }
  return {}
}

function normalizeLayoutProblems(payload: ClaimGenerateErrorPayload, fallbackMessage: string): ClaimPdfLayoutProblem[] {
  if (Array.isArray(payload.problems) && payload.problems.length > 0) {
    return payload.problems.map((p) => ({
      companyName: p.companyName,
      documentKind: p.documentKind,
      fieldKey: p.fieldKey,
      fieldLabel: String(p.fieldLabel ?? '입력 항목'),
      maxChars: Number(p.maxChars ?? 0),
      currentChars: Number(p.currentChars ?? 0),
      message: String(p.message ?? fallbackMessage),
    }))
  }
  const label = String(payload.fieldLabel ?? payload.fieldKey ?? '입력 항목')
  return [
    {
      fieldLabel: label,
      fieldKey: payload.fieldKey,
      maxChars: 0,
      currentChars: 0,
      message: fallbackMessage,
    },
  ]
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
    const problems = normalizeLayoutProblems(payload, apiError.message)
    return {
      type: 'pdf_overflow',
      message: apiError.message,
      fieldLabel: problems[0]?.fieldLabel ?? '입력 항목',
      fieldKey: problems[0]?.fieldKey ?? payload.fieldKey,
      problems,
    }
  }
  return { type: 'generic', message: apiError.message }
}