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

export type MaterialShareEffectiveThumb = {
  fileId: string | null
  status: 'ready' | 'generating' | 'failed' | 'none'
  url: string | null
  isManual: boolean
  error?: string | null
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
  effectiveThumb: MaterialShareEffectiveThumb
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

export type MaterialShareHtmlScriptSupport = 'none' | 'viewport-fit' | 'limited'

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
  thumbStatus: 'ready' | 'generating' | 'failed' | 'none'
  thumbError: string | null
  ownerPreviewPath: string
  htmlScriptSupport?: MaterialShareHtmlScriptSupport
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
  effectiveThumb: MaterialShareEffectiveThumb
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
  const payload = (await response.json().catch(() => ({}))) as {
    message?: string
    files?: MaterialShareOwnerFile[]
  }
  if (!response.ok) {
    throw new ApiError(payload.message ?? '파일 업로드에 실패했습니다.', response.status)
  }
  return payload
}

/** 단일 파일 업로드 + XMLHttpRequest 진행률 */
export function uploadMaterialShareFileWithProgress(
  token: string | null,
  materialId: string,
  file: File,
  onProgress: (percent: number) => void,
): Promise<MaterialShareOwnerFile[]> {
  const auth = requireToken(token)
  const url = resolveApiUrl(`/api/material-shares/${encodeURIComponent(materialId)}/files`)
  const form = new FormData()
  form.append('files', file)

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      }
    })
    xhr.addEventListener('load', () => {
      let payload: { message?: string; files?: MaterialShareOwnerFile[] } = {}
      try {
        payload = JSON.parse(xhr.responseText) as typeof payload
      } catch {
        payload = {}
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload.files ?? [])
        return
      }
      reject(new ApiError(payload.message ?? '파일 업로드에 실패했습니다.', xhr.status))
    })
    xhr.addEventListener('error', () => {
      reject(new ApiError('파일 업로드 중 네트워크 오류가 발생했습니다.', 0))
    })
    xhr.addEventListener('abort', () => {
      reject(new ApiError('업로드가 취소되었습니다.', 0))
    })
    xhr.open('POST', url)
    xhr.setRequestHeader('Authorization', authHeader(auth).Authorization)
    xhr.send(form)
  })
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

export function regenerateMaterialShareThumbs(
  token: string | null,
  materialId: string,
  body?: { all?: boolean },
) {
  return apiRequest<{ enqueued: number }>(
    `/api/material-shares/${encodeURIComponent(materialId)}/regenerate-thumbs`,
    {
      method: 'POST',
      token: requireToken(token),
      body: JSON.stringify({ all: true, ...body }),
    },
  )
}

export function regenerateMaterialShareFileThumb(
  token: string | null,
  materialId: string,
  fileId: string,
) {
  return apiRequest<{ ok: boolean }>(
    `/api/material-shares/${encodeURIComponent(materialId)}/files/${encodeURIComponent(fileId)}/regenerate-thumb`,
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