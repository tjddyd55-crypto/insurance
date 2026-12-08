import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FormButton } from '../../../../components/form'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../../components/ClaimDocumentViewer'
import ClaimCaseFaxSection from '../../components/ClaimCaseFaxSection'
import {
  generateClaimCaseDocuments,
  type ClaimCaseRecord,
  type ClaimCaseRequestSummary,
  type ClaimDocumentKind,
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
  onGoAttachments: () => void
}

const DOWNLOAD_KINDS: Array<{ kind: ClaimDocumentKind; label: string }> = [
  { kind: 'claim', label: '청구서' },
  { kind: 'consent', label: '동의서' },
  { kind: 'bundle', label: '청구서+동의서' },
  { kind: 'full', label: '전체(첨부 포함)' },
]

function isRequestGenerated(req: ClaimCaseRequestSummary): boolean {
  return req.generated || Boolean(req.generatedDocumentMetadata?.documents?.length)
}

function resolvePdfStatusLabel(
  req: ClaimCaseRequestSummary,
  busy: boolean,
  generateError: ClaimGenerateErrorView | null,
): { label: string; mod: string } {
  const generated = isRequestGenerated(req)
  if (busy) return { label: '생성 중…', mod: 'busy' }
  if (generated) return { label: '생성 완료', mod: 'done' }
  if (generateError) return { label: '생성 실패', mod: 'error' }
  return { label: '생성 전', mod: 'pending' }
}

function mergeRequests(
  caseRecord: ClaimCaseRecord,
  generated: ClaimCaseRequestSummary[] | null,
): ClaimCaseRequestSummary[] {
  const base = caseRecord.requests ?? []
  if (!generated?.length) return base
  const byId = new Map(generated.map((r) => [r.id, r]))
  return base.map((r) => byId.get(r.id) ?? r)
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
          청구정보 단계로 이동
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
          서명 단계로 이동
        </Link>
      </div>
    )
  }
  if (errorView.type === 'pdf_overflow') {
    return (
      <div className="claim-case-review__error-panel">
        <p>
          <strong>{errorView.fieldLabel}</strong> — 입력 내용을 줄여 주세요.
        </p>
        <Link className="claim-case-review__link" to="#" onClick={(e) => { e.preventDefault(); onGoInfo() }}>
          청구정보 단계로 이동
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
}: Props) {
  const [busy, setBusy] = useState(false)
  const [generateError, setGenerateError] = useState<ClaimGenerateErrorView | null>(null)
  const [requests, setRequests] = useState<ClaimCaseRequestSummary[]>(() => caseRecord.requests ?? [])
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerSources, setViewerSources] = useState<ClaimDocumentViewerSource[]>([])
  const [downloadBusy, setDownloadBusy] = useState<string | null>(null)

  const displayRequests = useMemo(() => mergeRequests(caseRecord, requests), [caseRecord, requests])

  const openPreview = useCallback(
    (requestId: number, kinds: ClaimDocumentKind[], title: string) => {
      const sources: ClaimDocumentViewerSource[] = kinds.map((kind) => ({
        kind: 'pdf',
        title: `${title} (${kind})`,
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
      const result = await generateClaimCaseDocuments(token, caseId)
      onCaseUpdated(result.case)
      setRequests(result.requests)
    } catch (e) {
      setGenerateError(mapClaimGenerateError(e))
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async (requestId: number, kind: ClaimDocumentKind) => {
    const key = `${requestId}-${kind}`
    setDownloadBusy(key)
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
    <section className="claim-case-step claim-case-review" aria-label="최종 검토">
      <header className="claim-case-step__header claim-case-review__header">
        <h2>최종 확인·PDF</h2>
        <p className="claim-case-step__hint claim-case-review__hint">
          PDF 다운로드는 보험회사 접수 완료를 의미하지 않습니다.
        </p>
      </header>

      <div className="claim-case-review__toolbar">
        <FormButton htmlType="button" variant="secondary" onClick={onGoAttachments}>
          첨부로 돌아가기
        </FormButton>
        <FormButton htmlType="button" variant="primary" loading={busy} onClick={() => void handleGenerate()}>
          PDF 생성
        </FormButton>
        <Link className="button button--secondary" to={`/insurance-claim/cases/${caseId}/detail`}>
          청구 상세 보기
        </Link>
      </div>

      {generateError ? (
        <GenerateErrorPanel errorView={generateError} onGoInfo={onGoInfo} onGoSignature={onGoSignature} />
      ) : null}

      <div className="claim-case-review__cards">
        {displayRequests.map((req) => {
          const meta = req.generatedDocumentMetadata
          const generated = isRequestGenerated(req)
          const status = resolvePdfStatusLabel(req, busy, generateError)
          const claimPages = pageCountForGeneratedKind(meta, 'claim')
          const consentPages = pageCountForGeneratedKind(meta, 'consent')
          const attachPages = attachmentPagesFromGenerated(meta)
          const fullPages = pageCountForGeneratedKind(meta, 'full')
          const statusDetail =
            !busy && !generated && generateError?.type === 'generic'
              ? generateError.message
              : null

          return (
            <article key={req.id} className="claim-case-review__card">
              <div className="claim-case-review__card-head">
                <h3 className="claim-case-review__company-name">
                  {req.companyName ?? `회사 #${req.insuranceCompanyId}`}
                </h3>
                <span className={`claim-case-review__status claim-case-review__status--${status.mod}`}>
                  {status.label}
                </span>
              </div>
              {statusDetail ? <p className="claim-case-step__error">{statusDetail}</p> : null}
              {!generated ? (
                <p className="claim-case-review__pending">PDF 생성 후 다운로드·미리보기를 사용할 수 있습니다.</p>
              ) : (
                <>
                  <p className="claim-case-review__doc-summary">보험회사별 실제 발송 문서</p>
                  <ul className="claim-case-review__page-list">
                    <li>보험금 청구서 {claimPages ?? '—'}페이지</li>
                    <li>개인정보 동의서 {consentPages ?? '—'}페이지</li>
                    <li>첨부 {attachPages}페이지</li>
                    <li>전체 {fullPages ?? '—'}페이지</li>
                  </ul>
                  <div className="claim-case-review__doc-actions">
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openPreview(req.id, ['full'], req.companyName ?? '전체 서류')}
                    >
                      전체 서류 미리보기
                    </FormButton>
                    {(['claim', 'consent'] as const).map((kind) => (
                      <FormButton
                        key={kind}
                        htmlType="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openPreview(req.id, [kind], req.companyName ?? kind)}
                      >
                        {kind === 'claim' ? '청구서 미리보기' : '동의서 미리보기'}
                      </FormButton>
                    ))}
                    {DOWNLOAD_KINDS.map(({ kind, label }) => (
                      <FormButton
                        key={kind}
                        htmlType="button"
                        variant="secondary"
                        size="sm"
                        loading={downloadBusy === `${req.id}-${kind}`}
                        onClick={() => void handleDownload(req.id, kind)}
                      >
                        {label}
                      </FormButton>
                    ))}
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      size="sm"
                      loading={downloadBusy === `share-${req.id}-full`}
                      onClick={() => void handleShare(req.id, 'full')}
                    >
                      공유
                    </FormButton>
                  </div>
                </>
              )}
              <ClaimCaseFaxSection
                token={token}
                caseId={caseId}
                requestId={req.id}
                companyName={req.companyName}
                generated={generated}
              />
            </article>
          )
        })}
      </div>

      <ClaimDocumentViewer open={viewerOpen} onClose={() => setViewerOpen(false)} sources={viewerSources} />
    </section>
  )
}