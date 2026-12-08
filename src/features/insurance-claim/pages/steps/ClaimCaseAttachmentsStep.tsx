import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import FileUploader from '../../../../components/common/FileUploader'
import { FormButton } from '../../../../components/form'
import { useMediaQuery } from '../../../../hooks/useMediaQuery'
import { useConfirmDialog } from '../../../../components/dialog'
import ClaimAttachmentPdfThumbnails from '../../components/ClaimAttachmentPdfThumbnails'
import ClaimAuthBlobImage from '../../components/ClaimAuthBlobImage'
import ClaimCaseAppFilesImportModal from '../../components/ClaimCaseAppFilesImportModal'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../../components/ClaimDocumentViewer'
import {
  fetchClaimCaseAttachmentBlob,
  importClaimCaseAppAttachments,
  patchClaimCaseAttachments,
  uploadClaimCaseAttachments,
  type ClaimCaseAttachment,
  type ClaimCaseRecord,
} from '../../api/claimCasesApi'
import {
  moveAttachment,
  removeAttachmentFromCase,
  setAttachmentRotation,
} from '../../utils/claimAttachmentListReducer'

type Props = {
  token: string
  caseId: number
  caseRecord: ClaimCaseRecord
  onCaseUpdated: (record: ClaimCaseRecord) => void
  onBack?: () => void
  onNext?: () => void
  variant?: 'wizard' | 'embedded'
  /** 고객 앱 접수 건 — import 모달에서 해당 요청 그룹 강조 */
  highlightCustomerClaimRequestId?: number | null
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function isPdfAttachment(item: ClaimCaseAttachment): boolean {
  const ct = item.contentType.toLowerCase()
  return ct.includes('pdf') || item.fileName.toLowerCase().endsWith('.pdf')
}

export default function ClaimCaseAttachmentsStep({
  token,
  caseId,
  caseRecord,
  onCaseUpdated,
  onBack,
  onNext,
  variant = 'wizard',
  highlightCustomerClaimRequestId = null,
}: Props) {
  const isEmbedded = variant === 'embedded'
  const [attachments, setAttachments] = useState<ClaimCaseAttachment[]>(caseRecord.attachments ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [viewer, setViewer] = useState<{ index: number; page?: number } | null>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const pdfRef = useRef<HTMLInputElement>(null)
  const { confirm, confirmDialog } = useConfirmDialog()
  const isMobileAttachUi = useMediaQuery('(max-width: 899px)')

  useEffect(() => {
    setAttachments(caseRecord.attachments ?? [])
    setError('')
  }, [caseId, caseRecord.attachments])

  const persist = useCallback(
    async (next: ClaimCaseAttachment[]) => {
      setBusy(true)
      setError('')
      try {
        const { case: updated } = await patchClaimCaseAttachments(token, caseId, next)
        setAttachments(updated.attachments ?? [])
        onCaseUpdated(updated)
      } catch (e) {
        setError(e instanceof Error ? e.message : '첨부 저장에 실패했습니다.')
      } finally {
        setBusy(false)
      }
    },
    [token, caseId, onCaseUpdated],
  )

  const handleUpload = async (files: File[] | FileList | null) => {
    const list = files == null ? [] : Array.isArray(files) ? files : [...files]
    if (!list.length) return
    setUploading('upload')
    setError('')
    try {
      const payload = await uploadClaimCaseAttachments(token, caseId, list)
      setAttachments(payload.case?.attachments ?? attachments)
      onCaseUpdated(payload.case!)
      if (payload.duplicates?.length) {
        setError(`이미 첨부된 파일입니다: ${payload.duplicates.join(', ')}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '업로드 실패')
    } finally {
      setUploading(null)
      setAttachMenuOpen(false)
    }
  }

  const handleImportApp = async (fileIds: number[]) => {
    setBusy(true)
    setError('')
    try {
      const res = await importClaimCaseAppAttachments(token, caseId, fileIds)
      setAttachments(res.case.attachments ?? [])
      onCaseUpdated(res.case)
      setImportOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오기 실패')
    } finally {
      setBusy(false)
    }
  }

  const viewerSources: ClaimDocumentViewerSource[] = useMemo(
    () =>
      attachments.map((item) => ({
        kind: isPdfAttachment(item) ? 'pdf' : 'image',
        title: item.fileName,
        fetchBlob: () => fetchClaimCaseAttachmentBlob(token, caseId, item.id),
      })),
    [attachments, token, caseId],
  )

  const removeOne = async (id: string) => {
    const ok = await confirm({
      title: '첨부 제외',
      message: '이 청구 건에서만 제외되며 원본은 보관됩니다. 계속할까요?',
      confirmLabel: '제외',
    })
    if (!ok) return
    await persist(removeAttachmentFromCase(attachments, id))
  }

  const removeAll = async () => {
    const ok = await confirm({
      title: '전체 삭제',
      message: '모든 첨부를 이 청구 건에서 제외합니다. 원본은 보관됩니다.',
      confirmLabel: '전체 삭제',
    })
    if (!ok) return
    await persist([])
  }

  const customerId = caseRecord.customerId

  const showCustomerAppImportCta =
    isEmbedded &&
    caseRecord.entryType === 'customer_app' &&
    caseRecord.customerClaimRequestId != null &&
    attachments.length === 0

  return (
    <section
      className={`claim-case-step claim-case-step--attachments${isEmbedded ? ' claim-case-step--embedded' : ''}`}
      id="claim-section-attachments"
    >
      {!isEmbedded ? (
        <header className="claim-case-step__header">
          <h2>첨부자료</h2>
          <p>진단서·영수증 등 추가 서류를 첨부하세요.</p>
        </header>
      ) : null}

      {showCustomerAppImportCta ? (
        <div className="claim-attach-customer-app-cta">
          <p>고객 앱으로 접수된 첨부자료를 이 청구 건으로 가져올 수 있습니다.</p>
          <FormButton
            htmlType="button"
            variant="primary"
            disabled={customerId == null}
            onClick={() => setImportOpen(true)}
          >
            고객 앱 접수 첨부자료 불러오기
          </FormButton>
        </div>
      ) : null}

      {error ? <p className="claim-case-step__error">{error}</p> : null}
      {isMobileAttachUi && uploading ? <p className="claim-case-step__hint">업로드 중…</p> : null}

      <div className="claim-attach-toolbar">
        {!isMobileAttachUi ? (
          <>
            <div className="claim-attach-toolbar__uploader">
              <FileUploader
                accept="image/*,application/pdf"
                multiple
                disabled={Boolean(uploading)}
                primaryHint="파일을 드래그하거나 클릭하여 선택하세요."
                hintLines={['이미지·PDF 파일 첨부 가능']}
                statusText={uploading ? '업로드 중…' : undefined}
                onFiles={(files) => void handleUpload(files)}
              />
            </div>
            <FormButton
              htmlType="button"
              variant="secondary"
              disabled={customerId == null}
              onClick={() => setImportOpen(true)}
            >
              고객 첨부자료 불러오기
            </FormButton>
          </>
        ) : (
          <>
            <FormButton htmlType="button" variant="primary" onClick={() => setAttachMenuOpen((v) => !v)}>
              첨부하기
            </FormButton>
            {attachMenuOpen ? (
              <div className="claim-attach-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => cameraRef.current?.click()}>
                  사진 촬영
                </button>
                <button type="button" role="menuitem" onClick={() => galleryRef.current?.click()}>
                  사진 선택
                </button>
                <button type="button" role="menuitem" onClick={() => pdfRef.current?.click()}>
                  PDF 파일 선택
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={customerId == null}
                  onClick={() => {
                    setAttachMenuOpen(false)
                    setImportOpen(true)
                  }}
                >
                  고객 앱 첨부자료 불러오기
                </button>
              </div>
            ) : null}
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="claim-attach-input-hidden"
              onChange={(e) => void handleUpload(e.target.files)}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              multiple
              className="claim-attach-input-hidden"
              onChange={(e) => void handleUpload(e.target.files)}
            />
            <input
              ref={pdfRef}
              type="file"
              accept="application/pdf"
              multiple
              className="claim-attach-input-hidden"
              onChange={(e) => void handleUpload(e.target.files)}
            />
          </>
        )}
        {attachments.length > 0 ? (
          <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => void removeAll()}>
            전체 삭제
          </FormButton>
        ) : null}
      </div>

      <ul className="claim-attach-list">
        {attachments.map((item, index) => (
          <li key={item.id} className="claim-attach-item">
            <button
              type="button"
              className="claim-attach-item__thumb-wrap"
              aria-label={`${item.fileName} 확대보기`}
              style={{ transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined }}
              onClick={() => setViewer({ index, page: 1 })}
            >
              {isPdfAttachment(item) ? (
                <PdfThumb token={token} caseId={caseId} item={item} />
              ) : (
                <ClaimAuthBlobImage
                  token={token}
                  className="claim-attach-item__thumb"
                  fetchBlob={() => fetchClaimCaseAttachmentBlob(token, caseId, item.id)}
                />
              )}
            </button>
            <div className="claim-attach-item__meta">
              <strong className="claim-attach-item__name">{item.fileName}</strong>
              <span className="claim-attach-item__detail">
                {item.pageCount != null ? `${item.pageCount}페이지 · ` : ''}
                {formatBytes(item.size)}
              </span>
            </div>
            <div className="claim-attach-item__actions">
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy || index === 0}
                onClick={() => void persist(moveAttachment(attachments, item.id, 'up'))}
              >
                위
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy || index === attachments.length - 1}
                onClick={() => void persist(moveAttachment(attachments, item.id, 'down'))}
              >
                아래
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void persist(setAttachmentRotation(attachments, item.id, 90))}
              >
                회전
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                onClick={() => setViewer({ index, page: 1 })}
              >
                확대보기
              </FormButton>
              <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => void removeOne(item.id)}>
                삭제
              </FormButton>
            </div>
            <p className="claim-attach-item__remove-hint">이 청구 건에서만 제외되며 원본은 보관됩니다.</p>
          </li>
        ))}
      </ul>

      {attachments.length === 0 ? <p className="claim-case-step__hint">첨부된 파일이 없습니다.</p> : null}

      {!isEmbedded && onBack && onNext ? (
        <footer className="claim-case-step__footer">
          <FormButton htmlType="button" variant="secondary" onClick={onBack}>
            이전
          </FormButton>
          <FormButton htmlType="button" variant="primary" onClick={onNext}>
            다음
          </FormButton>
        </footer>
      ) : null}

      {customerId != null ? (
        <ClaimCaseAppFilesImportModal
          open={importOpen}
          token={token}
          customerId={customerId}
          attached={attachments}
          busy={busy}
          highlightRequestId={highlightCustomerClaimRequestId ?? caseRecord.customerClaimRequestId ?? undefined}
          onClose={() => setImportOpen(false)}
          onConfirm={(ids) => void handleImportApp(ids)}
        />
      ) : null}

      <ClaimDocumentViewer
        open={viewer != null}
        onClose={() => setViewer(null)}
        sources={viewerSources}
        initialIndex={viewer?.index ?? 0}
        initialPage={viewer?.page ?? 1}
      />
      {confirmDialog}
    </section>
  )
}

function PdfThumb({
  token,
  caseId,
  item,
}: {
  token: string
  caseId: number
  item: ClaimCaseAttachment
}) {
  const [blob, setBlob] = useState<Blob | null>(null)
  useEffect(() => {
    let cancelled = false
    void fetchClaimCaseAttachmentBlob(token, caseId, item.id).then((b) => {
      if (!cancelled) setBlob(b)
    })
    return () => {
      cancelled = true
    }
  }, [token, caseId, item.id])
  if (!blob) return <div className="claim-attach-item__thumb claim-attach-item__thumb--loading">PDF</div>
  return <ClaimAttachmentPdfThumbnails blob={blob} rotation={item.rotation ?? 0} maxWidth={360} />
}