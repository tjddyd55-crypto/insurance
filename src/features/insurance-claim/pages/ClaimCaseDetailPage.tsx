import FaxPanel from '../components/FaxPanel'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FormButton } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import { getCustomerById } from '../../customers/api/customersApi'
import ClaimPageShell from '../components/ClaimPageShell'
import ClaimCaseHumanSummary from '../components/ClaimCaseHumanSummary'
import ClaimCaseReclaimModal from '../components/ClaimCaseReclaimModal'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../components/ClaimDocumentViewer'
import { getClaimCase, type ClaimCaseRecord, type ClaimDocumentKind } from '../api/claimCasesApi'
import {
  CLAIM_CASE_ENTRY_TYPE_LABELS,
  caseStatusLabel,
  claimTypeLabel,
  displayFaxStatusLabel,
  formatClaimCaseNumber,
  pageCountForGeneratedKind,
} from '../utils/claimCaseHelpers'
import {
  buildClaimCaseDocumentPreviewFetcher,
  downloadClaimCaseStoredDocument,
} from '../utils/claimCaseDocumentDownload'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'
import useIsMobile from '../../../hooks/useIsMobile'
import '../insurance-claim-form.css'

function parseCaseId(raw: string | undefined): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

const KIND_LABELS: Record<ClaimDocumentKind, string> = {
  claim: '청구서',
  consent: '동의서',
  bundle: '청구서+동의서',
  full: '전체(첨부 포함)',
}

export default function ClaimCaseDetailPage() {
  const { token } = useAuth()
  const reclaimModalVariant = useIsMobile() ? 'mobile' : 'pc'
  const { caseId: caseIdParam } = useParams()
  const caseId = parseCaseId(caseIdParam)

  const [caseRecord, setCaseRecord] = useState<ClaimCaseRecord | null>(null)
  const [customerName, setCustomerName] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reclaimOpen, setReclaimOpen] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerSources, setViewerSources] = useState<ClaimDocumentViewerSource[]>([])
  const [busyKind, setBusyKind] = useState('')

  const load = useCallback(async () => {
    if (!token || caseId == null) return
    setLoading(true)
    setError('')
    try {
      const { case: row } = await getClaimCase(token, caseId)
      setCaseRecord(row)
      if (row.customerId) {
        const customer = await getCustomerById(token, row.customerId)
        setCustomerName(customer?.name ?? `고객 #${row.customerId}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '청구 건을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token, caseId])

  useEffect(() => {
    setCaseRecord(null)
    setCustomerName('')
    if (caseId == null) return
    void load()
    return () => setCaseRecord(null)
  }, [caseId, load])

  const openPreview = (requestId: number, kind: ClaimDocumentKind, title: string) => {
    if (!token || caseId == null) return
    setViewerSources([
      {
        kind: 'pdf',
        title,
        fetchBlob: buildClaimCaseDocumentPreviewFetcher(token, caseId, requestId, kind),
      },
    ])
    setViewerOpen(true)
  }

  const redownload = async (requestId: number, kind: ClaimDocumentKind) => {
    if (!token || caseId == null) return
    setBusyKind(`${requestId}-${kind}`)
    try {
      await downloadClaimCaseStoredDocument(token, caseId, requestId, kind)
    } catch (e) {
      setError(e instanceof Error ? e.message : '다운로드 실패')
    } finally {
      setBusyKind('')
    }
  }

  if (caseId == null) {
    return (
      <ClaimPageShell title="청구 상세">
        <p>잘못된 청구 건 ID입니다.</p>
      </ClaimPageShell>
    )
  }

  const claimData = caseRecord?.commonData?.claimData ?? {}
  const claimNumber = caseRecord ? formatClaimCaseNumber(caseRecord.id, caseRecord.createdAt) : ''

  return (
    <ClaimPageShell
      title="청구 상세"
      subtitle="PDF 다운로드는 보험회사 접수·지급 완료를 뜻하지 않습니다."
      className="insurance-claim-case-detail-page"
    >

      {loading ? <p>불러오는 중…</p> : null}
      {error ? <p className="claim-case-step__error">{error}</p> : null}

      {caseRecord && token ? (
        <>
          <section className="claim-case-detail__summary">
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">청구번호</span>
              <span className="claim-detail-kv__value">{claimNumber}</span>
            </div>
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">고객</span>
              <span className="claim-detail-kv__value">
                {customerName}
                {caseRecord.customerId ? (
                  <>
                    {' '}
                    <Link to={`/insurance-claim/customers/${caseRecord.customerId}`}>이력</Link>
                  </>
                ) : null}
              </span>
            </div>
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">작성일</span>
              <span className="claim-detail-kv__value">{formatKstDateDisplay(caseRecord.createdAt)}</span>
            </div>
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">진입 유형</span>
              <span className="claim-detail-kv__value">
                {CLAIM_CASE_ENTRY_TYPE_LABELS[caseRecord.entryType] ?? caseRecord.entryType}
              </span>
            </div>
            {caseRecord.appSubmittedAt ? (
              <div className="claim-detail-kv">
                <span className="claim-detail-kv__label">고객앱 접수</span>
                <span className="claim-detail-kv__value">{formatKstDateDisplay(caseRecord.appSubmittedAt)}</span>
              </div>
            ) : null}
            {caseRecord.sourceCaseId ? (
              <div className="claim-detail-kv">
                <span className="claim-detail-kv__label">원본 청구</span>
                <span className="claim-detail-kv__value">
                  <Link to={`/insurance-claim/cases/${caseRecord.sourceCaseId}/detail`}>#{caseRecord.sourceCaseId}</Link>
                </span>
              </div>
            ) : null}
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">청구 사유</span>
              <span className="claim-detail-kv__value">
                {claimTypeLabel(claimData.claimType)} · {String(claimData.claimDescription ?? '').trim() || '—'}
              </span>
            </div>
            <ClaimCaseHumanSummary caseRecord={caseRecord} />
            {token && <FaxPanel key={caseId} id={caseId} token={token} />}

            <div className="claim-case-detail__actions">
              <Link className="button button--secondary" to={`/insurance-claim/cases/${caseId}#claim-section-review`}>
                작성·PDF
              </Link>
              <FormButton htmlType="button" variant="primary" onClick={() => setReclaimOpen(true)}>
                재청구
              </FormButton>
            </div>
          </section>

          {(caseRecord.requests ?? []).map((req) => {
            const meta = req.generatedDocumentMetadata
            const generatedAt = meta?.generatedAt
            const logs = req.downloadLog ?? []
            const faxLabel = displayFaxStatusLabel(req.faxStatus)

            return (
              <section key={req.id} className="claim-case-detail__insurer">
                <h2>{req.companyName} 청구서</h2>
                {req.pdfStale ? <p>청구 정보가 변경되었습니다. 최신 PDF를 생성해 주세요.</p> : null}
                <p>
                  상태: {caseStatusLabel(req.status)} {req.faxStatus === 'sent' ? '· 팩스: '+faxLabel : null}
                </p>
                {generatedAt ? (
                  <p className="claim-case-detail__meta">PDF 생성: {formatKstDateDisplay(generatedAt)}</p>
                ) : null}
                {meta?.templateVersions?.length ? (
                  <ul className="claim-case-detail__templates">
                    {meta.templateVersions.map((tv) => (
                      <li key={`${tv.documentType}-${tv.documentId}`}>
                        {tv.documentType === 'consent_form' ? '동의서' : tv.documentType === 'claim_form' ? '청구서' : '서류'} 양식 · 갱신 {formatKstDateDisplay(tv.updatedAt ?? null)}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {logs.length > 0 ? (
                  <>
                    <h3>다운로드 기록</h3>
                    <ul className="claim-case-detail__downloads">
                      {logs.map((log, index) => (
                        <li key={`${log.at}-${index}`}>
                          {KIND_LABELS[(log.kind as ClaimDocumentKind) ?? 'full'] ?? log.kind} ·{' '}
                          {formatKstDateDisplay(log.at ?? null)}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>다운로드 기록 없음</p>
                )}
                {req.generated && !req.pdfStale ? (
                  <div className="claim-case-detail__redownload">
                    <FormButton htmlType="button" variant="secondary" size="sm"
                      loading={busyKind === `${req.id}-full`}
                      onClick={() => void redownload(req.id, 'full')}>
                      다운로드
                    </FormButton>
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openPreview(req.id, 'full', `${req.companyName} 전체`)}
                    >
                      미리보기
                    </FormButton>
                  </div>
                ) : null}
                <p className="claim-case-detail__page-hint">
                  청구서 {pageCountForGeneratedKind(meta, 'claim') ?? '—'}p · 동의서{' '}
                  {pageCountForGeneratedKind(meta, 'consent') ?? '—'}p · 전체{' '}
                  {pageCountForGeneratedKind(meta, 'full') ?? '—'}p
                </p>
              </section>
            )
          })}

          <ClaimCaseReclaimModal
            open={reclaimOpen}
            onClose={() => setReclaimOpen(false)}
            token={token}
            source={caseRecord}
            variant={reclaimModalVariant}
          />
          <ClaimDocumentViewer open={viewerOpen} onClose={() => setViewerOpen(false)} sources={viewerSources} />
        </>
      ) : null}
    </ClaimPageShell>
  )
}