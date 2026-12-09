import FileUploader from '../../../components/common/FileUploader'
import { FormButton, FormInput, FormTextarea } from '../../../components/form'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../../lib/apiClient'
import { useInsurerNewsForm } from '../hooks/useInsurerNewsForm'
import type {
  LocalAttachmentDraft,
  NewsChannel,
  NewsletterDetail,
  NewsletterLinkPreview,
} from '../types'
import { uploadNewsletterAttachments } from '../services/insurerNews.service'
import { validateInsurerNewsFile } from '../utils/validateInsurerNewsFile'
import { LinkPreviewEditor } from './LinkPreviewEditor'
import { getNewsletterLinkPreview } from '../utils/getNewsletterLinkPreview.js'

const statusLabel: Record<string, string> = {
  pending: '대기',
  uploading: '업로드 중',
  completed: '완료',
  failed: '실패',
}

type NewsletterAnalysis = { title: string; bodyText: string; keywords: string[]; category: string }

type Props = {
  mode: 'create' | 'edit'
  analyzeAttachment?: (file: File) => Promise<NewsletterAnalysis>
  initial: NewsletterDetail | null
  onSubmit: (draft: NewsletterDetail) => void | Promise<void>
  onCancel: () => void
  /** GA/원수사 컨텍스트 — 저장 시 NewsletterDetail 에 주입 */
  context: {
    gaCode: string
    insurerCode: string
    insurerName: string
    insurerSlug: string
  }
  /** 수정 시 기존 id / 신규 시 undefined → 내부에서 생성 */
  newsletterId?: string
  /** 저장 전 R2 업로드 후 CDN URL 기준으로 저장 */
  authToken: string | null
  channel?: NewsChannel
  uploadAttachments?: (
    token: string,
    drafts: LocalAttachmentDraft[],
  ) => Promise<LocalAttachmentDraft[]>
  /** 소식지 전용 — 기본 false (다른 사용처에 자동 적용 금지) */
  enableLinkPreview?: boolean
  /** 링크 미리보기 API — board-writer 화면에서 `/api/board-writer/link-preview` 주입 */
  linkPreviewEndpoint?: string
  enableAutoLinking?: boolean
  enablePhoneLinks?: boolean
  /** GA 회사 변경 시 미저장 자료 보호 및 저장 중 변경 방지. */
  onDraftStateChange?: (state: { dirty: boolean; busy: boolean }) => void
}

/** API 저장용 — 반드시 cdnUrl + objectKey (미리보기 blob 금지) */
function buildDraftForApi(
  id: string,
  ctx: Props['context'],
  bodyText: string,
  attachmentItems: LocalAttachmentDraft[],
  initial: NewsletterDetail | null,
  linkPreview: NewsletterLinkPreview | null | undefined,
): NewsletterDetail {
  const summary = bodyText.trim() || '요약 없음'
  const ok = attachmentItems.filter((a) => a.status !== 'failed')
  const images = ok.filter((a) => a.kind === 'image')
  const files = ok.filter((a) => a.kind === 'file')

  const attachments = ok.map((a, i) => {
    const url = a.cdnUrl ?? ''
    const objectKey = a.objectKey ?? ''
    const mimeType =
      a.mimeType ?? (a.kind === 'file' ? 'application/pdf' : a.file.type || 'application/octet-stream')
    const size = a.sizeBytes ?? a.file.size
    if (!url || !objectKey) {
      throw new Error('첨부 업로드 정보가 없습니다. 다시 시도해 주세요.')
    }
    return {
      id: a.existingAttachmentId ?? a.localId,
      kind: a.kind,
      url,
      objectKey,
      fileName: a.file.name || (a.kind === 'file' ? `file-${i}.pdf` : `image-${i}.webp`),
      mimeType,
      size,
      sortOrder: i,
    }
  })

  const heroImageUrl = images[0]?.cdnUrl ?? null

  return {
    id,
    gaCode: ctx.gaCode,
    insurerCode: ctx.insurerCode,
    insurerName: ctx.insurerName,
    insurerSlug: ctx.insurerSlug,
    title: '',
    summary,
    heroImageUrl,
    publishedAt: initial?.publishedAt ?? new Date().toISOString(),
    status: initial?.status ?? 'PUBLISHED',
    hasImages: images.length > 0,
    hasPdf: files.length > 0,
    hasTextBody: bodyText.trim().length > 0,
    bodyText: bodyText.trim(),
    attachments,
    // enableLinkPreview 미사용 시 필드를 생략해 기존 payload.linkPreview 를 유지한다.
    ...(linkPreview !== undefined ? { linkPreview: linkPreview ?? null } : {}),
  }
}

export function InsurerNewsForm({
  mode,
  initial,
  onSubmit,
  onCancel,
  context,
  newsletterId,
  authToken,
  channel = 'INSURER',
  uploadAttachments,
  enableLinkPreview = false,
  linkPreviewEndpoint,
  onDraftStateChange,
  analyzeAttachment,
}: Props) {
  const form = useInsurerNewsForm(initial)
  const [submitError, setSubmitError] = useState('')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [analysis, setAnalysis] = useState<NewsletterAnalysis | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [busyMessage, setBusyMessage] = useState<string | null>(null)
  const [linkPreview, setLinkPreview] = useState<NewsletterLinkPreview | null>(
    getNewsletterLinkPreview(initial) ?? null,
  )

  const dirty = title !== (initial?.title ?? '') || form.isDirty || Boolean(linkPreview && !initial)
  const busy = Boolean(busyMessage)
  useEffect(() => { onDraftStateChange?.({ dirty, busy }) }, [onDraftStateChange, dirty, busy])

  const validateNewsletterFile = useCallback((file: File): string | null => {
    const v = validateInsurerNewsFile(file)
    return v.ok ? null : v.message
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError('')
    const id =
      newsletterId ??
      initial?.id ??
      `nl-${context.gaCode.toLowerCase()}-${context.insurerCode.toLowerCase()}-${Date.now()}`

    if (!authToken?.trim()) {
      setSubmitError('로그인이 필요합니다.')
      return
    }
    setBusyMessage('저장 중...')

    try {
      const uploaded = uploadAttachments
        ? await uploadAttachments(authToken, form.attachments)
        : await uploadNewsletterAttachments(authToken, form.attachments, {
            presignInsurerCode: context.insurerCode,
            channel,
          })
      form.replaceAttachments(uploaded)
      if (uploaded.some((a) => a.status === 'failed')) {
        setSubmitError('일부 파일 업로드에 실패했습니다. 실패한 항목을 확인한 뒤 다시 시도해 주세요.')
        return
      }
      const draft = buildDraftForApi(
        id,
        context,
        form.bodyText,
        uploaded,
        initial,
        enableLinkPreview ? linkPreview : undefined,
      )
      await onSubmit(analyzeAttachment ? { ...draft, title: title.trim() } : draft)
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '저장에 실패했습니다.'
      setSubmitError(msg)
    } finally {
      setBusyMessage(null)
    }
  }

  return (
    <form onSubmit={(ev) => void handleSubmit(ev)} className="auth-card card" style={{ padding: 16 }}>
      <h1 style={{ marginTop: 0, fontSize: '1.25rem' }}>{mode === 'create' ? '새 소식지' : '소식지 수정'}</h1>

      {analyzeAttachment ? (
        <label className="field">
          <span className="field__label">제목</span>
          <FormInput value={title} maxLength={150} onChange={event => setTitle(event.target.value)} />
        </label>
      ) : null}
      <label className="field">
        <span className="field__label">내용</span>
        <FormTextarea
          value={form.bodyText}
          onChange={(e) => form.setBodyText(e.target.value)}
          rows={8}
          className="admin-form-input"
          style={{ height: 'auto', minHeight: 160, paddingTop: 12, paddingBottom: 12 }}
          placeholder="본문을 입력하세요"
        />
      </label>

      {enableLinkPreview ? (
        <div className="field" style={{ marginTop: 8 }}>
          <LinkPreviewEditor
            bodyText={form.bodyText}
            authToken={authToken}
            initialPreview={getNewsletterLinkPreview(initial) ?? null}
            onPreviewChange={setLinkPreview}
            previewEndpoint={linkPreviewEndpoint}
          />
        </div>
      ) : null}

      {busyMessage ? (
        <p className="insurer-news-muted" style={{ marginBottom: 12 }}>
          {busyMessage}
        </p>
      ) : null}

      {submitError ? (
        <p
          className="insurer-news-upload-row__status insurer-news-upload-row__status--err"
          style={{ marginBottom: 12, whiteSpace: 'pre-line' }}
        >
          {submitError}
        </p>
      ) : null}

      <div className="field">
        <span className="field__label">파일</span>
        <p className="insurer-news-muted" style={{ margin: '0 0 8px', fontSize: 13 }}>
          첨부를 제거하고 저장하면 해당 파일이 스토리지에서 영구 삭제됩니다.
        </p>
        <FileUploader
          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
          validateFile={validateNewsletterFile}
          onFiles={(files) => form.addAttachments(files)}
          disabled={Boolean(busyMessage)}
          primaryHint="이미지 또는 PDF를 드래그하여 놓거나, 클릭하여 선택하세요."
          hintLines={[
            '이미지는 본문에 표시되고, PDF는 다운로드 링크로만 제공됩니다.',
            'JPG · PNG · WEBP · GIF · PDF (이미지·PDF 각 최대 10MB)',
          ]}
        />
        <div className="insurer-news-upload-list">
          {form.attachments.map((row) => (
            <div key={row.localId} className="insurer-news-upload-row">
              {row.kind === 'image' && row.previewUrl ? (
                <img className="insurer-news-upload-row__thumb" src={row.previewUrl} alt="" />
              ) : (
                <div className="insurer-news-upload-row__pdf">PDF</div>
              )}
              <div className="insurer-news-upload-row__info">
                <p className="insurer-news-upload-row__name">{row.file.name || '(이름 없음)'}</p>
                <p
                  className={`insurer-news-upload-row__status${row.status === 'failed' ? ' insurer-news-upload-row__status--err' : ''}`}
                >
                  {statusLabel[row.status] ?? row.status}
                  {row.errorMessage ? ` — ${row.errorMessage}` : ''}
                </p>
              </div>
              {analyzeAttachment && row.file.size > 0 ? (
                <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={async () => {
                  setSubmitError('')
                  setAnalysis(null)
                  setBusyMessage('자료 분석 중…')
                  try {
                    setAnalysis(await analyzeAttachment(row.file))
                  } catch (error) {
                    setSubmitError(error instanceof Error ? error.message : '자료를 분석하지 못했습니다.')
                  } finally {
                    setBusyMessage(null)
                  }
                }}>AI 분석</FormButton>
              ) : null}
              <FormButton
                htmlType="button"
                variant="secondary"
                className="button button--secondary"
                onClick={() => form.removeAttachment(row.localId)}
              >
                삭제
              </FormButton>
            </div>
          ))}
        </div>
      </div>

      {analysis ? (
        <section className="field">
          <h2>분석 결과</h2>
          <p>{analysis.title}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{analysis.bodyText}</p>
          {analysis.category ? <p>분류 {analysis.category}</p> : null}
          {analysis.keywords.length > 0 ? <p>키워드 {analysis.keywords.join(', ')}</p> : null}
          <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => {
            if (analysis.title) setTitle(analysis.title)
            if (analysis.bodyText) {
              form.setBodyText([form.bodyText.trim(), analysis.bodyText].filter(Boolean).join('\n\n'))
            }
            setAnalysis(null)
          }}>작성에 적용</FormButton>
        </section>
      ) : null}
      {analyzeAttachment ? (
        <div className="field">
          <FormButton htmlType="button" variant="secondary" aria-expanded={previewOpen} onClick={() => setPreviewOpen(open => !open)}>
            미리보기
          </FormButton>
          {previewOpen ? (
            <section>
              {title ? <h2>{title}</h2> : null}
              <p style={{ whiteSpace: 'pre-wrap' }}>{form.bodyText}</p>
              {form.attachments.length > 0 ? (
                <ul>{form.attachments.map(item => <li key={item.localId}>{item.file.name}</li>)}</ul>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', marginTop: 20 }}>
        <FormButton
          htmlType="button"
          variant="secondary"
          className="button button--secondary"
          onClick={onCancel}
          disabled={Boolean(busyMessage)}
        >
          취소
        </FormButton>
        <FormButton htmlType="submit" variant="primary" className="button button--primary" disabled={Boolean(busyMessage)}>
          {mode === 'create' ? '등록' : '저장'}
        </FormButton>
      </div>
    </form>
  )
}
