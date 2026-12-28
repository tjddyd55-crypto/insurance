import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FormButton } from '../../../../components/form'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../../components/ClaimDocumentViewer'
import {
  ClaimReviewFaxSendButton,
  ClaimReviewFaxStatusBadge,
  FaxPanelReviewProvider,
} from '../../components/FaxPanelReviewParts'
import {
  fetchClaimCaseLayoutCheck,
  generateClaimCaseDocuments,
  type ClaimCaseRecord,
  type ClaimCaseRequestSummary,
  type ClaimDocumentKind,
  type ClaimPdfLayoutProblem,
} from '../../api/claimCasesApi'
import {
  attachmentPagesFromGenerated,
  pageCountForGeneratedKind,
} from '../../utils/claimCaseHelpers'
import {
  buildClaimCaseDocumentPreviewFetcher,
  downloadClaimCaseStoredDocument,
  shareClaimCaseDocumentIfSupported,
} from '../../utils/claimCaseDocumentDownload'
import { mapClaimGenerateError, type ClaimGenerateErrorView } from '../../utils/claimCaseGenerateErrors'

type Props = {
  token: string
  caseId: number
  caseRecord: ClaimCaseRecord
  onCaseUpdated: (row: ClaimCaseRecord) => void
  onGoInfo: () => void
  onGoSignature: () => void
  onGoAttachments?: () => void
  onSaveDraft?: () => void
  generateDisabled?: boolean
  saveState?: 'idle' | 'saving' | 'saved' | 'error'
  variant?: 'wizard' | 'embedded'
  /** 저장·서명 업로드 등 선행 처리 후 PDF 생성(원스톱 흐름) */
  onGenerateDocuments?: () => Promise<void>
  layoutCheckEnabled?: boolean
}

function isRequestGenerated(req: ClaimCaseRequestSummary): boolean {
  return req.generated && Boolean(req.generatedDocumentMetadata?.documents?.some(doc => doc.kind === 'full'))
}

function resolvePdfStatusLabel(
  req: ClaimCaseRequestSummary,
  busy: boolean,
  generateError: ClaimGenerateErrorView | null,
): { label: string; mod: string } {
  const generated = isRequestGenerated(req)
  if (busy) return { label: '생성 중…', mod: 'busy' }
  if (generated && req.pdfStale) return { label: '수정됨 · 다시 생성 필요', mod: 'stale' }
  if (generated) return { label: '생성 완료', mod: 'done' }
  if (generateError) return { label: '생성 실패', mod: 'error' }
  return { label: '생성 전', mod: 'pending' }
}

export function PdfOverflowProblemsList({ problems }: { problems: ClaimPdfLayoutProblem[] }) {
  return (
    <ul>
      {problems.map((problem, index) => (
        <li key={`${problem.fieldKey ?? problem.fieldLabel}-${index}`}>{problem.message}</li>
      ))}
    </ul>
  )
}

function GenerateErrorPanel({
  errorView,
  onGoInfo,
  onGoSignature,
}: {
  errorView: ClaimGenerateErrorView
  onGoInfo: () => void
  onGoSignature: () => void
}) {
  if (errorView.type === 'required_missing') {
    return (
      <div className="claim-case-review__error-panel">
        <p>{errorView.message}</p>
        <ul>
          {errorView.labels.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
        <Link className="claim-case-review__link" to="#" onClick={(e) => { e.preventDefault(); onGoInfo() }}>
          청구 정보 섹션으로 이동
        </Link>
      </div>
    )
  }
  if (errorView.type === 'signature_required' || errorView.type === 'signature_stale') {
    return (
      <div className="claim-case-review__error-panel">
        <p>{errorView.message}</p>
        <ul>
          {errorView.roles.map((role) => (
            <li key={role}>{role}</li>
          ))}
        </ul>
        <Link className="claim-case-review__link" to="#" onClick={(e) => { e.preventDefault(); onGoSignature() }}>
          서명 섹션으로 이동
        </Link>
      </div>
    )
  }
  if (errorView.type === 'pdf_overflow') {
    return (
      <div className="claim-case-review__error-panel">
        <p>PDF에 들어가지 않는 입력이 있습니다.</p>
        <PdfOverflowProblemsList problems={errorView.problems} />
        <Link className="claim-case-review__link" to="#" onClick={(e) => { e.preventDefault(); onGoInfo() }}>
          청구 정보 섹션으로 이동
        </Link>
      </div>
    )
  }
  return <p className="claim-case-step__error">{errorView.message}</p>
}

export default function ClaimCaseReviewStep({
  token,
  caseId,
  caseRecord,
  onCaseUpdated,
  onGoInfo,
  onGoSignature,
  onGoAttachments,
  onSaveDraft,
  generateDisabled = false,
  saveState = 'idle',
  variant = 'wizard',
  onGenerateDocuments,
  layoutCheckEnabled = true,
}: Props) {
  const isEmbedded = variant === 'embedded'
  const [busy, setBusy] = useState(false)
  const [generateError, setGenerateError] = useState<ClaimGenerateErrorView | null>(null)
  const [layoutProblems, setLayoutProblems] = useState<ClaimPdfLayoutProblem[]>([])
  const [layoutCheckBusy, setLayoutCheckBusy] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerSources, setViewerSources] = useState<ClaimDocumentViewerSource[]>([])
  const [downloadBusy, setDownloadBusy] = useState<string | null>(null)

  const displayRequests = caseRecord.requests ?? []
  const layoutFingerprint = `${caseRecord.updatedAt ?? ''}:${displayRequests.map((r) => r.id).join(',')}`

  useEffect(() => {
    if (!layoutCheckEnabled || caseId <= 0) {
      setLayoutProblems([])
      setLayoutCheckBusy(false)
      return
    }
    let cancelled = false
    setLayoutCheckBusy(true)
    void fetchClaimCaseLayoutCheck(token, caseId)
      .then((result) => {
        if (!cancelled) {
          setLayoutProblems(result.ok ? [] : result.problems ?? [])
        }
      })
      .catch(() => {
        if (!cancelled) setLayoutProblems([])
      })
      .finally(() => {
        if (!cancelled) setLayoutCheckBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [token, caseId, layoutFingerprint, layoutCheckEnabled])

  const generateBlockedByLayout = layoutProblems.length > 0

  const openPreview = useCallback(
    (requestId: number, kinds: ClaimDocumentKind[], title: string) => {
      const sources: ClaimDocumentViewerSource[] = kinds.map((kind) => ({
        kind: 'pdf',
        title,
        fetchBlob: buildClaimCaseDocumentPreviewFetcher(token, caseId, requestId, kind),
      }))
      setViewerSources(sources)
      setViewerOpen(true)
    },
    [token, caseId],
  )

  const handleGenerate = async () => {
    setBusy(true)
    setGenerateError(null)
    try {
      if (onGenerateDocuments) {
        await onGenerateDocuments()
      } else {
        const result = await generateClaimCaseDocuments(token, caseId)
        onCaseUpdated(result.case)
      }
    } catch (e) {
      setGenerateError(mapClaimGenerateError(e))
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async (requestId: number, kind: ClaimDocumentKind) => {
    const key = `${requestId}-${kind}`
    setDownloadBusy(key)
    setGenerateError(null)
    try {
      await downloadClaimCaseStoredDocument(token, caseId, requestId, kind)
    } catch (e) {
      setGenerateError({ type: 'generic', message: e instanceof Error ? e.message : '다운로드 실패' })
    } finally {
      setDownloadBusy(null)
    }
  }

  const handleShare = async (requestId: number, kind: ClaimDocumentKind) => {
    const key = `share-${requestId}-${kind}`
    setDownloadBusy(key)
    setGenerateError(null)
    try {
      const shared = await shareClaimCaseDocumentIfSupported(token, caseId, requestId, kind)
      if (!shared) {
        await downloadClaimCaseStoredDocument(token, caseId, requestId, kind)
      }
    } catch (e) {
      setGenerateError({ type: 'generic', message: e instanceof Error ? e.message : '공유 실패' })
    } finally {
      setDownloadBusy(null)
    }
  }

  return (
    <section
      className={`claim-case-step claim-case-review${isEmbedded ? ' claim-case-step--embedded' : ''}`}
      id="claim-section-review"
      aria-label="최종 검토"
    >
      {!isEmbedded ? (
        <header className="claim-case-step__header claim-case-review__header">
          <h2>최종 확인·PDF</h2>
          <p className="claim-case-step__hint claim-case-review__hint">
            PDF 다운로드는 보험회사 접수 완료를 의미하지 않습니다.
          </p>
        </header>
      ) : (
        <p className="claim-case-step__hint claim-case-review__hint">
          PDF 다운로드는 보험회사 접수 완료를 의미하지 않습니다.
        </p>
      )}

      <div className="claim-case-review__toolbar">
        {!isEmbedded && onGoAttachments ? (
          <FormButton htmlType="button" variant="secondary" onClick={onGoAttachments}>
            첨부로 돌아가기
          </FormButton>
        ) : null}
        {onSaveDraft ? (
          <FormButton
            htmlType="button"
            variant="secondary"
            loading={saveState === 'saving'}
            onClick={onSaveDraft}
          >
            임시저장
          </FormButton>
        ) : null}
        <FormButton
          htmlType="button"
          variant="primary"
          loading={busy}
          disabled={generateDisabled || generateBlockedByLayout || layoutCheckBusy || caseRecord.editable === false}
          onClick={() => void handleGenerate()}
        >
          PDF 생성
        </FormButton>
        {caseId > 0 ? (
          <Link className="button button--secondary" to={`/insurance-claim/cases/${caseId}/detail`}>
            청구 상세 보기
          </Link>
        ) : null}
      </div>

      {generateBlockedByLayout ? (
        <div className="claim-case-review__error-panel" role="alert">
          <p>서명 전에 PDF 칸 크기를 확인해 주세요. 아래 항목을 줄인 뒤 다시 시도할 수 있습니다.</p>
          <PdfOverflowProblemsList problems={layoutProblems} />
          <Link className="claim-case-review__link" to="#" onClick={(e) => { e.preventDefault(); onGoInfo() }}>
            청구 정보 섹션으로 이동
          </Link>
        </div>
      ) : null}

      {generateError ? (
        <GenerateErrorPanel errorView={generateError} onGoInfo={onGoInfo} onGoSignature={onGoSignature} />
      ) : null}

      {(() => {
        const faxVersion = JSON.stringify(
          displayRequests.map((r) => [r.generatedDocumentMetadata?.generatedAt, r.pdfStale]),
        )
        const cards = (
          <div className="claim-case-review__cards">
            {displayRequests.map((req) => {
              const meta = req.generatedDocumentMetadata
              const generated = isRequestGenerated(req)
              const stale = Boolean(req.pdfStale)
              const allowPreviewDownload = generated && !stale && !generateDisabled && !busy
              const pdfStatus = resolvePdfStatusLabel(req, busy, generateError)
              const claimPages = pageCountForGeneratedKind(meta, 'claim')
              const consentPages = pageCountForGeneratedKind(meta, 'consent')
              const attachPages = attachmentPagesFromGenerated(meta)
              const fullPages = pageCountForGeneratedKind(meta, 'full')
              const statusDetail =
                !busy && !generated && generateError?.type === 'generic'
                  ? generateError.message
                  : null
              const showDocActions = !generateDisabled && !busy

              return (
                <article key={req.id} className="claim-case-review__card">
                  <div className="claim-case-review__card-head">
                    <h3 className="claim-case-review__company-name">
                      {req.companyName ?? `회사 #${req.insuranceCompanyId}`} 청구서
                    </h3>
                    <div className="claim-case-review__badge-row">
                      <span
                        className={`claim-case-review__status claim-case-review__status--${pdfStatus.mod}`}
                      >
                        {pdfStatus.label}
                      </span>
                      <ClaimReviewFaxStatusBadge requestId={req.id} />
                    </div>
                  </div>
                  {statusDetail ? <p className="claim-case-step__error">{statusDetail}</p> : null}
                  {stale ? (
                    <p className="claim-case-step__hint">
                      청구 내용 또는 첨부가 변경되었습니다. PDF를 다시 생성해 주세요.
                    </p>
                  ) : null}
                  {!generated ? (
                    <p className="claim-case-review__pending">
                      PDF 생성 후 다운로드·미리보기를 사용할 수 있습니다.
                    </p>
                  ) : allowPreviewDownload ? (
                    <>
                      <p className="claim-case-review__doc-summary">보험회사별 실제 발송 문서</p>
                      <div className="claim-case-review__meta-chips" aria-label="문서 페이지 구성">
                        <span className="claim-case-review__meta-chip">
                          청구서 {claimPages ?? '—'}p
                        </span>
                        <span className="claim-case-review__meta-chip">
                          동의서 {consentPages ?? '—'}p
                        </span>
                        <span className="claim-case-review__meta-chip">첨부 {attachPages}p</span>
                        <span className="claim-case-review__meta-chip">
                          전체 {fullPages ?? '—'}p
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="claim-case-review__pending">
                      다시 생성 후 미리보기·다운로드를 사용할 수 있습니다.
                    </p>
                  )}
                  {showDocActions ? (
                    <div className="claim-case-review__doc-actions">
                      {allowPreviewDownload ? (
                        <>
                          <FormButton
                            htmlType="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              openPreview(req.id, ['full'], `${req.companyName ?? '보험회사'} 청구서`)
                            }
                          >
                            미리보기
                          </FormButton>
                          <FormButton
                            htmlType="button"
                            variant="secondary"
                            size="sm"
                            loading={downloadBusy === `${req.id}-full`}
                            onClick={() => void handleDownload(req.id, 'full')}
                          >
                            다운로드
                          </FormButton>
                          <FormButton
                            htmlType="button"
                            variant="secondary"
                            size="sm"
                            loading={downloadBusy === `share-${req.id}-full`}
                            onClick={() => void handleShare(req.id, 'full')}
                          >
                            공유
                          </FormButton>
                        </>
                      ) : null}
                      <ClaimReviewFaxSendButton requestId={req.id} />
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        )

        if (!generateDisabled && !busy) {
          return (
            <FaxPanelReviewProvider key={caseId} token={token} id={caseId} version={faxVersion}>
              {cards}
            </FaxPanelReviewProvider>
          )
        }
        return cards
      })()}
      <ClaimDocumentViewer open={viewerOpen} onClose={() => setViewerOpen(false)} sources={viewerSources} />
    </section>
  )
}