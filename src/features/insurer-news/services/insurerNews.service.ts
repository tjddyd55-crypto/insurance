import { apiRequest, ApiError, resolveApiUrl } from '../../../lib/apiClient'
import { listCompanyDirectory } from '../../company-registry/api/companyRegistryApi'
import { isNewsletterInCompanyScope } from '../lib/insurerNewsCompanyScope'
import { cdnUrlForObjectKey } from '../lib/insurerNewsCdn'
import { validateInsurerNewsFile } from '../utils/validateInsurerNewsFile'
import type {
  InsurerSummary,
  LocalAttachmentDraft,
  NewsChannel,
  NewsletterBoard,
  NewsletterDetail,
  NewsletterItem,
} from '../types'

export type PublishContextApi = {
  gaCode: string
  insurerCode: string
  insurerName: string
  insurerSlug: string
  newsChannel?: NewsChannel
}

const DEFAULT_NEWS_CHANNEL: NewsChannel = 'INSURER'

function normalizeChannel(channel?: NewsChannel): NewsChannel {
  return channel === 'LOSS_ADJUSTER' ? 'LOSS_ADJUSTER' : DEFAULT_NEWS_CHANNEL
}

function sortByPublishedDesc(items: NewsletterItem[]): NewsletterItem[] {
  return [...items].sort((a, b) => {
    const ta = new Date(a.publishedAt).getTime()
    const tb = new Date(b.publishedAt).getTime()
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0)
  })
}

export type InsurerNewsFeedResponse = {
  newsletters: NewsletterItem[]
  insurers: InsurerSummary[]
}

export type DynamicNewsletterBoardFeedResponse = {
  board: NewsletterBoard
  newsletters: NewsletterItem[]
}

export type DynamicNewsletterBoardFeedResult =
  | { kind: 'success'; board: NewsletterBoard; newsletters: NewsletterItem[] }
  | { kind: 'forbidden' }
  | { kind: 'not_found'; message: string }
  | { kind: 'error'; message: string }

export async function listVisibleNewsletterBoards(token?: string | null): Promise<NewsletterBoard[]> {
  if (!token?.trim()) {
    return []
  }
  return apiRequest<NewsletterBoard[]>('/api/insurer-news/boards', { token })
}

export async function listAdminNewsletterBoards(token: string): Promise<NewsletterBoard[]> {
  return apiRequest<NewsletterBoard[]>('/api/admin/newsletter-boards', { token })
}

export async function listGaAdminNewsletterBoards(token: string): Promise<NewsletterBoard[]> {
  return apiRequest<NewsletterBoard[]>('/api/ga-admin/newsletter-boards', { token })
}

export async function createGlobalNewsletterBoard(
  token: string,
  input: { label: string; description?: string | null; sortOrder?: number },
): Promise<NewsletterBoard> {
  return apiRequest<NewsletterBoard>('/api/admin/newsletter-boards/global', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  })
}

export async function createGaNewsletterBoard(
  token: string,
  input: { label: string; description?: string | null; sortOrder?: number },
): Promise<NewsletterBoard> {
  return apiRequest<NewsletterBoard>('/api/ga-admin/newsletter-boards', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  })
}

export async function createNewsletterBoard(
  token: string,
  input: { label: string; isPublic?: boolean; contentScope?: 'global' | 'ga'; boardScope?: 'global' | 'ga' },
): Promise<NewsletterBoard> {
  if (input.boardScope === 'global' || input.contentScope === 'global' || input.isPublic) {
    return createGlobalNewsletterBoard(token, { label: input.label })
  }
  return createGaNewsletterBoard(token, { label: input.label })
}

export async function deleteNewsletterBoard(
  token: string,
  boardId: string,
): Promise<NewsletterBoard | { ok: true; id: string; label: string; postCount: number; writerCount: number } | null> {
  // 일반 보드: 200 soft-delete JSON. 손해사정사 시스템 보드: 200 + 비활성 JSON.
  const result = await apiRequest<
    NewsletterBoard | { ok: true; id: string; label: string; postCount: number; writerCount: number } | void
  >(`/api/admin/newsletter-boards/${encodeURIComponent(boardId)}`, {
    method: 'DELETE',
    token,
  })
  return result && typeof result === 'object' && 'id' in result ? result : null
}

export type NewsletterBoardDeleteImpact = {
  boardId: string
  label: string
  postCount: number
  writerCount: number
  attachmentCount: number
  canDelete: boolean
}

export async function fetchNewsletterBoardDeleteImpact(
  token: string,
  boardId: string,
): Promise<NewsletterBoardDeleteImpact> {
  return apiRequest<NewsletterBoardDeleteImpact>(
    `/api/admin/newsletter-boards/${encodeURIComponent(boardId)}/delete-impact`,
    { token },
  )
}

export async function enableNewsletterBoard(
  token: string,
  boardId: string,
  options?: { role?: string },
): Promise<NewsletterBoard> {
  const role = String(options?.role ?? '').toUpperCase()
  const path =
    role === 'GA_ADMIN' || role === 'GA_STAFF'
      ? `/api/ga-admin/newsletter-boards/${encodeURIComponent(boardId)}/enable`
      : `/api/admin/newsletter-boards/${encodeURIComponent(boardId)}/enable`
  return apiRequest<NewsletterBoard>(path, {
    method: 'POST',
    token,
  })
}

export async function disableNewsletterBoard(
  token: string,
  boardId: string,
  options?: { role?: string },
): Promise<NewsletterBoard> {
  const role = String(options?.role ?? '').toUpperCase()
  const path =
    role === 'GA_ADMIN' || role === 'GA_STAFF'
      ? `/api/ga-admin/newsletter-boards/${encodeURIComponent(boardId)}/disable`
      : `/api/admin/newsletter-boards/${encodeURIComponent(boardId)}/disable`
  return apiRequest<NewsletterBoard>(path, {
    method: 'POST',
    token,
  })
}

export async function updateNewsletterBoard(
  token: string,
  boardId: string,
  input: { label: string; description?: string | null },
  options?: { role?: string },
): Promise<NewsletterBoard> {
  const role = String(options?.role ?? '').toUpperCase()
  const path =
    role === 'GA_ADMIN' || role === 'GA_STAFF'
      ? `/api/ga-admin/newsletter-boards/${encodeURIComponent(boardId)}`
      : `/api/admin/newsletter-boards/${encodeURIComponent(boardId)}`
  return apiRequest<NewsletterBoard>(path, {
    method: 'PATCH',
    token,
    body: JSON.stringify({
      label: input.label.trim(),
      description: input.description?.trim() ? input.description.trim() : null,
    }),
  })
}

async function fetchPublishContextApi(token: string, options?: { channel?: NewsChannel }): Promise<PublishContextApi> {
  const channel = normalizeChannel(options?.channel)
  const q = channel === DEFAULT_NEWS_CHANNEL ? '' : `?channel=${encodeURIComponent(channel)}`
  return apiRequest<PublishContextApi>(`/api/insurer-news/manager/publish-context${q}`, { token })
}

async function fetchInsurerNewsFeed(
  gaCode: string,
  token: string,
  opts?: { limit?: number; insurerSlug?: string; channel?: NewsChannel },
): Promise<InsurerNewsFeedResponse> {
  const channel = normalizeChannel(opts?.channel)
  const limit = opts?.limit ?? 500
  const sp = new URLSearchParams({
    gaCode: gaCode.trim(),
    limit: String(limit),
    channel,
  })
  if (opts?.insurerSlug?.trim()) {
    sp.set('insurerSlug', opts.insurerSlug.trim().toLowerCase())
  }
  try {
    const payload = await apiRequest<InsurerNewsFeedResponse | unknown[]>(
      `/api/insurer-news/feed?${sp}`,
      { token },
    )
    if (Array.isArray(payload)) {
      return { newsletters: [], insurers: [] }
    }
    return payload as InsurerNewsFeedResponse
  } catch {
    return { newsletters: [], insurers: [] }
  }
}

export async function getRecentNewslettersByGa(
  gaCode: string,
  limit = 8,
  token?: string | null,
  options?: { channel?: NewsChannel },
): Promise<NewsletterItem[]> {
  if (!token?.trim()) {
    return []
  }
  const { newsletters } = await fetchInsurerNewsFeed(gaCode, token, {
    limit: Math.max(limit, 50),
    channel: options?.channel,
  })
  return sortByPublishedDesc(newsletters).slice(0, limit)
}

export async function getNewslettersByInsurer(
  gaCode: string,
  insurerSlug: string,
  token?: string | null,
  options?: { channel?: NewsChannel },
): Promise<NewsletterItem[]> {
  if (!token?.trim()) {
    return []
  }
  const { newsletters } = await fetchInsurerNewsFeed(gaCode, token, {
    insurerSlug: insurerSlug.trim().toLowerCase(),
    limit: 500,
    channel: options?.channel,
  })
  return sortByPublishedDesc(newsletters)
}

export async function getNewsletterDetail(
  gaCode: string,
  newsletterId: string,
  token?: string | null,
  options?: { channel?: NewsChannel },
): Promise<NewsletterDetail | null> {
  if (!token?.trim()) {
    return null
  }
  const q = new URLSearchParams({ gaCode, channel: normalizeChannel(options?.channel) })
  try {
    return await apiRequest<NewsletterDetail>(`/api/insurer-news/feed/${encodeURIComponent(newsletterId)}?${q}`, {
      token,
    })
  } catch {
    return null
  }
}

export async function getNewsletterInsurerCounts(
  token: string,
  gaCode: string,
  search: string,
  view: { kind: 'all' | 'favorites' } | { kind: 'folder'; folderId: string },
  signal: AbortSignal,
): Promise<InsurerSummary[]> {
  const query = new URLSearchParams({ gaCode, limit: '1', q: search.trim(), collection: view.kind })
  if (view.kind === 'folder') query.set('folderId', view.folderId)
  const { insurers } = await apiRequest<InsurerNewsFeedResponse>(`/api/insurer-news/feed?${query}`, { token, signal })
  return insurers
}

export async function getInsurersForGa(
  gaCode: string,
  token?: string | null,
  options?: { channel?: NewsChannel },
): Promise<InsurerSummary[]> {
  if (!token?.trim()) {
    return []
  }
  const { insurers } = await fetchInsurerNewsFeed(gaCode, token, { limit: 1, channel: options?.channel })
  return [...insurers].sort((a, b) => a.insurerName.localeCompare(b.insurerName, 'ko'))
}

export async function getAllPublishedForGa(
  gaCode: string,
  token?: string | null,
  options?: { channel?: NewsChannel },
): Promise<NewsletterItem[]> {
  if (!token?.trim()) {
    return []
  }
  const { newsletters } = await fetchInsurerNewsFeed(gaCode, token, { limit: 500, channel: options?.channel })
  return sortByPublishedDesc(newsletters)
}

export async function getDynamicNewsletterBoardFeed(
  boardSlug: string,
  token?: string | null,
): Promise<DynamicNewsletterBoardFeedResult> {
  if (!token?.trim() || !boardSlug.trim()) {
    return { kind: 'error', message: '소식지 메뉴를 불러올 수 없습니다.' }
  }
  try {
    const payload = await apiRequest<DynamicNewsletterBoardFeedResponse>(
      `/api/insurer-news/boards/${encodeURIComponent(boardSlug.trim())}/newsletters?limit=500`,
      { token },
    )
    return {
      kind: 'success',
      board: payload.board,
      newsletters: payload.newsletters,
    }
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 403) {
        return { kind: 'forbidden' }
      }
      if (e.status === 404) {
        return { kind: 'not_found', message: '게시판을 찾을 수 없습니다.' }
      }
      if (e.status >= 500 || e.message === 'DB_ERROR') {
        return {
          kind: 'error',
          message: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
        }
      }
      return { kind: 'error', message: e.message }
    }
    return {
      kind: 'error',
      message: e instanceof Error ? e.message : '소식지 목록을 불러오지 못했습니다.',
    }
  }
}

export async function getDynamicNewsletterBoardDetail(
  boardSlug: string,
  newsletterId: string,
  token?: string | null,
  boardId?: string | null,
): Promise<NewsletterDetail | null> {
  if (!token?.trim() || !boardSlug.trim() || !newsletterId.trim()) {
    return null
  }
  const boardQuery = boardId?.trim() ? `?boardId=${encodeURIComponent(boardId.trim())}` : ''
  try {
    return await apiRequest<NewsletterDetail>(
      `/api/insurer-news/boards/${encodeURIComponent(boardSlug.trim())}/newsletters/${encodeURIComponent(newsletterId.trim())}${boardQuery}`,
      { token },
    )
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      throw e
    }
    return null
  }
}

/**
 * @param presignInsurerCode GA 스태프 등 세션 외 원수사 지정이 필요할 때 presign body에 포함
 */
export async function uploadNewsletterAttachments(
  token: string,
  drafts: LocalAttachmentDraft[],
  options?: { presignInsurerCode?: string; channel?: NewsChannel },
): Promise<LocalAttachmentDraft[]> {
  const presignInsurerCode = options?.presignInsurerCode?.trim()
  const channel = normalizeChannel(options?.channel)
  const out: LocalAttachmentDraft[] = []
  for (const item of drafts) {
    if (item.status === 'failed') {
      out.push(item)
      continue
    }
    if (item.cdnUrl && item.objectKey) {
      out.push({ ...item, status: 'completed' })
      continue
    }
    if (item.file.size === 0 && item.existingAttachmentId) {
      if (!item.cdnUrl || !item.objectKey) {
        out.push({
          ...item,
          status: 'failed',
          errorMessage: '기존 첨부 메타가 없습니다. 페이지를 새로고침 후 다시 시도해 주세요.',
        })
        continue
      }
      out.push(item)
      continue
    }

    const v = validateInsurerNewsFile(item.file)
    if (!v.ok) {
      out.push({ ...item, status: 'failed', errorMessage: v.message })
      continue
    }

    const contentType = item.file.type || (v.kind === 'file' ? 'application/pdf' : 'image/jpeg')
    try {
      const presignBody: Record<string, unknown> = {
        fileName: item.file.name || 'file',
        contentType,
        sizeBytes: item.file.size,
      }
      if (presignInsurerCode) {
        presignBody.insurerCode = presignInsurerCode
      }
      presignBody.channel = channel
      const presign = await apiRequest<{
        uploadUrl: string
        objectKey: string
        putHeaders?: Record<string, string>
      }>('/api/insurer-news/attachments/presign', {
        method: 'POST',
        token,
        body: JSON.stringify(presignBody),
      })

      const putHeaders: Record<string, string> = {
        'Content-Type': contentType,
        ...(presign.putHeaders ?? {}),
      }

      let putOk = false
      try {
        const put = await fetch(presign.uploadUrl, {
          method: 'PUT',
          headers: putHeaders,
          body: item.file,
        })
        putOk = put.ok
        if (!put.ok) {
          console.warn(
            '[upload-fail]',
            JSON.stringify({
              stage: 'r2-put',
              objectKey: presign.objectKey,
              status: put.status,
              at: new Date().toISOString(),
            }),
          )
        }
      } catch (putErr) {
        console.warn(
          '[upload-fail]',
          JSON.stringify({
            stage: 'r2-put',
            objectKey: presign.objectKey,
            message: putErr instanceof Error ? putErr.message : String(putErr),
            at: new Date().toISOString(),
          }),
        )
      }

      if (!putOk) {
        // R2 브라우저 CORS 차단 시 서버 경유 fallback
        const q = new URLSearchParams({
          objectKey: presign.objectKey,
          channel,
          contentType,
        })
        if (presignInsurerCode) {
          q.set('insurerCode', presignInsurerCode)
        }
        const proxyResp = await fetch(resolveApiUrl(`/api/insurer-news/attachments/upload-proxy?${q}`), {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
            Authorization: `Bearer ${token}`,
          },
          body: item.file,
        })
        if (!proxyResp.ok) {
          let msg = `업로드 실패 (${proxyResp.status})`
          try {
            const errBody = (await proxyResp.json()) as { message?: string; code?: string }
            if (errBody?.message?.trim()) {
              msg = String(errBody.message).trim()
            }
            if (errBody?.code?.trim()) {
              msg = `${msg} (${errBody.code})`
            }
          } catch {
            // non-JSON error body
          }
          out.push({ ...item, status: 'failed', errorMessage: msg })
          continue
        }
      }

      try {
        const completeBody: Record<string, unknown> = {
          objectKey: presign.objectKey,
          byteSize: item.file.size,
          contentType,
        }
        if (presignInsurerCode) {
          completeBody.insurerCode = presignInsurerCode
        }
        completeBody.channel = channel
        await apiRequest<void>('/api/insurer-news/attachments/upload-complete', {
          method: 'POST',
          token,
          body: JSON.stringify(completeBody),
        })
      } catch (completeErr) {
        console.warn(
          '[upload-complete-fail]',
          JSON.stringify({
            objectKey: presign.objectKey,
            message: completeErr instanceof Error ? completeErr.message : String(completeErr),
            at: new Date().toISOString(),
          }),
        )
      }

      const url = cdnUrlForObjectKey(presign.objectKey)
      out.push({
        ...item,
        status: 'completed',
        cdnUrl: url,
        objectKey: presign.objectKey,
        mimeType: contentType,
        sizeBytes: item.file.size,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : '업로드에 실패했습니다.'
      console.error(
        '[upload-fail]',
        JSON.stringify({ stage: 'presign-or-network', message: msg, at: new Date().toISOString() }),
      )
      out.push({ ...item, status: 'failed', errorMessage: msg })
    }
  }
  return out
}

export async function createManagerNewsletter(
  token: string,
  draft: NewsletterDetail,
  options?: { channel?: NewsChannel },
): Promise<NewsletterDetail> {
  return apiRequest<NewsletterDetail>('/api/insurer-news/manager/newsletters', {
    method: 'POST',
    token,
    body: JSON.stringify({
      bodyText: draft.bodyText,
      status: draft.status,
      gaCode: draft.gaCode,
      insurerCode: draft.insurerCode,
      insurerSlug: draft.insurerSlug,
      insurerName: draft.insurerName,
      channel: normalizeChannel(options?.channel),
      summary: draft.summary,
      publishedAt: draft.publishedAt,
      ...(draft.linkPreview !== undefined ? { linkPreview: draft.linkPreview ?? null } : {}),
      attachments: draft.attachments.map((a) => ({
        kind: a.kind,
        url: a.url,
        objectKey: a.objectKey,
        fileName: a.fileName,
        mimeType: a.mimeType,
        size: a.size,
        sortOrder: a.sortOrder,
      })),
    }),
  })
}

export async function updateManagerNewsletter(
  token: string,
  newsletterId: string,
  draft: NewsletterDetail,
  options?: { channel?: NewsChannel },
): Promise<NewsletterDetail> {
  return apiRequest<NewsletterDetail>(`/api/insurer-news/manager/newsletters/${encodeURIComponent(newsletterId)}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify({
      bodyText: draft.bodyText,
      status: draft.status,
      gaCode: draft.gaCode,
      insurerCode: draft.insurerCode,
      insurerSlug: draft.insurerSlug,
      insurerName: draft.insurerName,
      channel: normalizeChannel(options?.channel),
      summary: draft.summary,
      publishedAt: draft.publishedAt,
      ...(draft.linkPreview !== undefined ? { linkPreview: draft.linkPreview ?? null } : {}),
      attachments: draft.attachments.map((a) => ({
        kind: a.kind,
        url: a.url,
        objectKey: a.objectKey,
        fileName: a.fileName,
        mimeType: a.mimeType,
        size: a.size,
        sortOrder: a.sortOrder,
      })),
    }),
  })
}

export async function deleteManagerNewsletter(
  token: string,
  newsletterId: string,
  options?: { channel?: NewsChannel },
): Promise<void> {
  const q = new URLSearchParams({ channel: normalizeChannel(options?.channel) })
  await apiRequest<void>(`/api/insurer-news/manager/newsletters/${encodeURIComponent(newsletterId)}?${q}`, {
    method: 'DELETE',
    token,
  })
}

export async function listManagerNewsletters(token: string, options?: { channel?: NewsChannel }): Promise<NewsletterItem[]> {
  const q = new URLSearchParams({ channel: normalizeChannel(options?.channel) })
  return apiRequest<NewsletterItem[]>(`/api/insurer-news/manager/newsletters?${q}`, { token })
}

export async function getManagerNewsletterDetail(
  token: string,
  id: string,
  options?: { channel?: NewsChannel },
): Promise<NewsletterDetail | null> {
  try {
    const q = new URLSearchParams({ channel: normalizeChannel(options?.channel) })
    return await apiRequest<NewsletterDetail>(`/api/insurer-news/manager/newsletters/${encodeURIComponent(id)}?${q}`, {
      token,
    })
  } catch {
    return null
  }
}

export async function deleteNewsletterAttachment(token: string, attachmentId: string): Promise<void> {
  await apiRequest<void>(`/api/insurer-news/attachments/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
    token,
  })
}

export async function getNewslettersForInsurerManagerCompany(
  token: string,
  gaCode: string,
  companyMasterId: number,
  options?: { channel?: NewsChannel },
): Promise<NewsletterItem[]> {
  const channel = normalizeChannel(options?.channel)
  if (channel === 'LOSS_ADJUSTER') {
    return listManagerNewsletters(token, { channel })
  }
  const rows = await listManagerNewsletters(token, { channel: options?.channel })
  const companies = await listCompanyDirectory(token)
  const entry = companies.find((r) => r.id === companyMasterId)
  if (!entry) {
    return []
  }
  return rows.filter((item) => isNewsletterInCompanyScope(item as NewsletterDetail, entry, gaCode))
}

export async function getNewsletterDetailForInsurerManager(
  token: string,
  gaCode: string,
  companyMasterId: number,
  newsletterId: string,
  options?: { channel?: NewsChannel },
): Promise<NewsletterDetail | null> {
  const channel = normalizeChannel(options?.channel)
  if (channel === 'LOSS_ADJUSTER') {
    return getManagerNewsletterDetail(token, newsletterId, { channel })
  }
  const detail = await getManagerNewsletterDetail(token, newsletterId, { channel: options?.channel })
  if (!detail) {
    return null
  }
  const companies = await listCompanyDirectory(token)
  const entry = companies.find((r) => r.id === companyMasterId)
  if (!entry || !isNewsletterInCompanyScope(detail, entry, gaCode)) {
    return null
  }
  return detail
}

export async function resolveInsurerManagerPublishContext(
  token: string,
  gaCode: string,
  companyMasterId: number,
  options?: { channel?: NewsChannel },
): Promise<PublishContextApi | { error: string }> {
  try {
    const channel = normalizeChannel(options?.channel)
    const apiCtx = await fetchPublishContextApi(token, { channel })
    if (apiCtx.gaCode.toUpperCase() !== gaCode.trim().toUpperCase()) {
      return { error: 'GA 정보가 일치하지 않습니다. 다시 로그인해 주세요.' }
    }
    if (channel === 'LOSS_ADJUSTER') {
      return {
        gaCode: apiCtx.gaCode.toUpperCase(),
        insurerCode: apiCtx.insurerCode,
        insurerName: apiCtx.insurerName,
        insurerSlug: apiCtx.insurerSlug,
      }
    }
    const rows = await listCompanyDirectory(token)
    const entry = rows.find((r) => r.id === companyMasterId)
    if (!entry) {
      return { error: '소속 원수사 정보를 찾을 수 없습니다. GA 관리자에게 문의해 주세요.' }
    }
    if (apiCtx.insurerCode.toUpperCase() !== entry.companyCode.trim().toUpperCase()) {
      return { error: '원수사 정보가 일치하지 않습니다. GA 관리자에게 문의해 주세요.' }
    }
    return {
      gaCode: apiCtx.gaCode.toUpperCase(),
      insurerCode: apiCtx.insurerCode,
      insurerName: apiCtx.insurerName,
      insurerSlug: apiCtx.insurerSlug,
    }
  } catch {
    return { error: '발행 컨텍스트를 불러오지 못했습니다. 다시 로그인해 주세요.' }
  }
}

export function listGaNewsletterPublishContexts(token: string): Promise<PublishContextApi[]> {
  return apiRequest<PublishContextApi[]>('/api/insurer-news/ga/publish-contexts', { token })
}
export async function classifyGaNewsletterImage(token: string, file: File): Promise<string | null> {
  const body = new FormData()
  body.append('file', file)
  const response = await fetch(resolveApiUrl('/api/insurer-news/ga/ai-classify-image'), { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body })
  if (!response.ok) throw new Error('보험회사 자동 판별에 실패했습니다. 직접 선택해 주세요.')
  const result = await response.json() as { insurerCode: string | null }
  return result.insurerCode
}
