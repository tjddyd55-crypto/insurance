import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FormButton } from '../../../components/form'
import { useConfirmDialog } from '../../../components/dialog'
import { apiRequest, resolveApiUrl } from '../../../lib/apiClient'
import { uploadBoardWriterAttachments } from '../services/publicBoardWriter.service'
import type { NewsletterDetail } from '../types'
import { InsurerNewsForm } from './InsurerNewsForm'

export function newsletterBoardAdminPostPath(boardId: string) {
  return `/api/insurer-news/manage-boards/${encodeURIComponent(boardId)}`
}

export function NewsletterBoardAdminPostForm({ token, boardId, newsletterId, onClose }: {
  token: string
  boardId: string
  newsletterId?: string
  onClose: (changed: boolean) => void
}) {
  const basePath = newsletterBoardAdminPostPath(boardId)
  const postPath = `${basePath}/newsletters${newsletterId ? `/${encodeURIComponent(newsletterId)}` : ''}`
  const context = useQuery({
    queryKey: ['newsletter-admin-context', boardId, token],
    queryFn: () => apiRequest<{ label: string }>(`${basePath}/context`, { token }),
    retry: false,
  })
  const detail = useQuery({
    queryKey: ['newsletter-admin-detail', boardId, newsletterId, token],
    queryFn: () => apiRequest<NewsletterDetail>(postPath, { token }),
    enabled: Boolean(newsletterId && context.data),
    retry: false,
  })
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const { confirm, confirmDialog } = useConfirmDialog()
  if (context.isPending || (newsletterId && detail.isLoading)) return <p>불러오는 중…</p>
  if (!context.data || (newsletterId && !detail.data)) return <p role="alert">소식지 작성 권한 또는 게시물을 확인할 수 없습니다.</p>

  return (
    <section>
      {confirmDialog}
      {deleteError ? <p role="alert">{deleteError}</p> : null}
      <InsurerNewsForm
        mode={newsletterId ? 'edit' : 'create'}
        initial={detail.data ?? null}
        context={{ gaCode: 'GLOBAL', insurerCode: 'BOARD', insurerName: context.data.label, insurerSlug: 'board' }}
        authToken={token}
        analyzeAttachment={async file => {
          const body = new FormData()
          body.append('file', file)
          const response = await fetch(resolveApiUrl(`${basePath}/analyze`), {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            body,
          })
          if (!response.ok) {
            const error = await response.json().catch(() => null)
            throw new Error(error?.message || '자료를 분석하지 못했습니다.')
          }
          return response.json()
        }}
        enableLinkPreview
        enableAutoLinking
        enablePhoneLinks
        uploadAttachments={(authToken, drafts) =>
          uploadBoardWriterAttachments(authToken, '', drafts, `${basePath}/attachments/presign`)}
        onCancel={() => onClose(false)}
        onSubmit={async draft => {
          const { title, bodyText, status, attachments, linkPreview } = draft
          await apiRequest(postPath, {
            method: newsletterId ? 'PATCH' : 'POST',
            token,
            body: JSON.stringify({ title, bodyText, status, attachments, linkPreview }),
          })
          onClose(true)
        }}
      />
      {newsletterId ? (
        <FormButton htmlType="button" variant="secondary" disabled={deleting} onClick={async () => {
          if (!await confirm({ title: '소식지 삭제', message: '이 소식지와 첨부자료를 삭제하시겠습니까?', tone: 'danger', confirmLabel: '삭제', cancelLabel: '취소' })) return
          setDeleting(true)
          setDeleteError('')
          try {
            await apiRequest(postPath, { method: 'DELETE', token })
            onClose(true)
          } catch (error) {
            setDeleteError(error instanceof Error ? error.message : '삭제하지 못했습니다.')
            setDeleting(false)
          }
        }}>삭제</FormButton>
      ) : null}
    </section>
  )
}
