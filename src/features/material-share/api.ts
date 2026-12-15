import { ApiError, apiRequest, resolveApiUrl } from '../../lib/apiClient'

function authHeader(token: string) {
  return { Authorization: `Bearer ${token.trim()}` }
}

function requireToken(token: string | null | undefined): string {
  const t = String(token ?? '').trim()
  if (!t) throw new Error('로그인이 필요합니다.')
  return t
}

export type MaterialShareAllowedType = 'image' | 'pdf' | 'office' | 'html'

export type MaterialShareClientSettings = {
  enabled: boolean
  maxFileBytes: number
  maxFilesPerMaterial: number
  maxMaterialsPerUser: number
  allowedTypes: MaterialShareAllowedType[]
  perUserQuotaBytes: number
}

export type MaterialShareListItem = {
  id: string
  title: string
  description: string | null
  isActive: boolean
  allowDownload: boolean
  viewCount: number
  fileCount: number
  totalBytes: number
  coverThumbUrl: string | null
  shareUrl: string | null
  shareToken: string
  createdAt: string
  updatedAt: string
}

export type MaterialShareListResponse = {
  items: MaterialShareListItem[]
  usage: {
    usedBytes: number
    quotaBytes: number
    materialCount: number
    maxMaterials: number
  }
  settings: MaterialShareClientSettings
  featureEnabled: boolean
}

export type MaterialShareOwnerFile = {
  id: string
  kind: string
  originalName: string
  mimeType: string
  ext: string
  sizeBytes: number
  sortOrder: number
  conversionStatus: string | null
  conversionError: string | null
  pageCount: number | null
  hasThumb: boolean
  ownerPreviewPath: string
}

export type MaterialShareDetail = {
  id: string
  title: string
  description: string | null
  isActive: boolean
  allowDownload: boolean
  viewCount: number
  totalBytes: number
  coverFileId: string | null
  shareUrl: string | null
  shareToken: string
  createdAt: string
  updatedAt: string
  files: MaterialShareOwnerFile[]
}

export type PublicMaterialShareItem = {
  id: string
  kind: string
  name: string
  viewUrl: string
  status: 'ready' | 'pending' | 'failed'
  pageCount: number | null
  pdfUrl?: string
}

export type PublicMaterialSharePayload = {
  title: string
  description: string | null
  allowDownload: boolean
  items: PublicMaterialShareItem[]
  ogImageUrl: string
}

export type AdminMaterialShareUsage = {
  totalMaterials: number
  totalFiles: number
  totalBytes: number
  conversionFailedCount: number
  topUsers: {
    userId: string
    name: string
    username: string
    materials: number
    bytes: number
  }[]
}

export function listMaterialShares(token: string | null, signal?: AbortSignal) {
  return apiRequest<MaterialShareListResponse>('/api/material-shares', {
    token: requireToken(token),
    signal,
  })
}

export function createMaterialShare(
  token: string | null,
  body: { title: string; description?: string; allowDownload?: boolean },
) {
  return apiRequest<MaterialShareListItem>('/api/material-shares', {
    method: 'POST',
    token: requireToken(token),
    body: JSON.stringify(body),
  })
}

export function getMaterialShareDetail(token: string | null, id: string, signal?: AbortSignal) {
  return apiRequest<MaterialShareDetail>(`/api/material-shares/${encodeURIComponent(id)}`, {
    token: requireToken(token),
    signal,
  })
}

export function patchMaterialShare(
  token: string | null,
  id: string,
  body: Partial<{
    title: string
    description: string | null
    isActive: boolean
    allowDownload: boolean
    coverFileId: string | null
  }>,
) {
  return apiRequest<MaterialShareDetail>(`/api/material-shares/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token: requireToken(token),
    body: JSON.stringify(body),
  })
}

export function deleteMaterialShare(token: string | null, id: string) {
  return apiRequest<{ ok: boolean }>(`/api/material-shares/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: requireToken(token),
  })
}

export async function uploadMaterialShareFiles(token: string | null, id: string, files: File[]) {
  const form = new FormData()
  for (const file of files) {
    form.append('files', file)
  }
  const response = await fetch(resolveApiUrl(`/api/material-shares/${encodeURIComponent(id)}/files`), {
    method: 'POST',
    headers: authHeader(requireToken(token)),
    body: form,
  })
  const payload = (await response.json().catch(() => ({}))) as { message?: string; files?: unknown }
  if (!response.ok) {
    throw new ApiError(payload.message ?? '파일 업로드에 실패했습니다.', response.status)
  }
  return payload
}

export function reorderMaterialShareFiles(token: string | null, id: string, fileIds: string[]) {
  return apiRequest<{ ok: boolean }>(`/api/material-shares/${encodeURIComponent(id)}/files/order`, {
    method: 'PATCH',
    token: requireToken(token),
    body: JSON.stringify({ fileIds }),
  })
}

export function deleteMaterialShareFile(token: string | null, materialId: string, fileId: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/material-shares/${encodeURIComponent(materialId)}/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE', token: requireToken(token) },
  )
}

export function retryMaterialShareConversion(token: string | null, materialId: string, fileId: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/material-shares/${encodeURIComponent(materialId)}/files/${encodeURIComponent(fileId)}/retry-conversion`,
    { method: 'POST', token: requireToken(token) },
  )
}

export function fetchAdminMaterialShareSettings(token: string | null) {
  return apiRequest<MaterialShareClientSettings & { updatedAt?: string; updatedBy?: string }>(
    '/api/admin/material-share/settings',
    { token: requireToken(token) },
  )
}

export function putAdminMaterialShareSettings(
  token: string | null,
  body: Partial<{
    enabled: boolean
    perUserQuotaBytes: number
    maxFileBytes: number
    maxFilesPerMaterial: number
    maxMaterialsPerUser: number
    allowedTypes: MaterialShareAllowedType[]
  }>,
) {
  return apiRequest<MaterialShareClientSettings>('/api/admin/material-share/settings', {
    method: 'PUT',
    token: requireToken(token),
    body: JSON.stringify(body),
  })
}

export function fetchAdminMaterialShareUsage(token: string | null) {
  return apiRequest<AdminMaterialShareUsage>('/api/admin/material-share/usage', {
    token: requireToken(token),
  })
}

export async function fetchPublicMaterialShare(token: string): Promise<PublicMaterialSharePayload> {
  const trimmed = String(token ?? '').trim()
  const response = await fetch(
    resolveApiUrl(`/api/public/material-shares/${encodeURIComponent(trimmed)}`),
    { credentials: 'omit', headers: { Accept: 'application/json' } },
  )
  const payload = (await response.json().catch(() => ({}))) as PublicMaterialSharePayload & {
    message?: string
  }
  if (!response.ok) {
    throw new ApiError(payload.message ?? '공유 자료를 찾을 수 없습니다.', response.status)
  }
  return payload
}