import { ApiError, apiRequest, resolveApiUrl } from '../../../lib/apiClient'

export type ClaimPublicSignSummary = {
  status: string
  expiresAt: string
  signerRoleLabel: string
  maskedSignerName: string
  companies: string[]
  unifiedGuardianConsent?: boolean
}

export type ClaimPublicSignVerifyResult = {
  session: string
  documents: Array<{ requestId: number; kinds: string[]; companyName?: string }>
}

export async function getPublicClaimSignSummary(token: string): Promise<ClaimPublicSignSummary> {
  return apiRequest<ClaimPublicSignSummary>(`/api/public/claim-sign/${encodeURIComponent(token)}`)
}

export async function verifyPublicClaimSign(token: string, birth6: string): Promise<ClaimPublicSignVerifyResult> {
  return apiRequest<ClaimPublicSignVerifyResult>(`/api/public/claim-sign/${encodeURIComponent(token)}/verify`, {
    method: 'POST',
    body: JSON.stringify({ birth6 }),
  })
}

export function buildPublicClaimSignDocumentUrl(
  token: string,
  requestId: number,
  kind: string,
  session: string,
): string {
  const query = new URLSearchParams({ session })
  return resolveApiUrl(
    `/api/public/claim-sign/${encodeURIComponent(token)}/documents/${requestId}/${kind}?${query}`,
  )
}

export async function submitPublicClaimSign(
  token: string,
  body: { session: string; agreeAll: boolean; pngBase64: string },
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/public/claim-sign/${encodeURIComponent(token)}/sign`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function mapPublicSignHttpError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 410) return error.message || '서명 링크를 사용할 수 없습니다.'
    if (error.status === 401) return error.message || '생년월일이 일치하지 않습니다.'
  }
  if (error instanceof Error) return error.message
  return '요청을 처리하지 못했습니다.'
}