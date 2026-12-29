import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FormButton } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import { getCustomerById } from '../../customers/api/customersApi'
import {
  createClaimCase,
  listCustomerClaimAppRequests,
  listCustomerClaimCases,
  type ClaimCaseRecord,
} from '../api/claimCasesApi'
import ClaimCustomerAppImportModal from '../components/ClaimCustomerAppImportModal'
import ClaimCaseReclaimModal from '../components/ClaimCaseReclaimModal'
import ClaimPageShell from '../components/ClaimPageShell'
import {
  caseStatusLabel,
  claimTypeLabel,
} from '../utils/claimCaseHelpers'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'
import useIsMobile from '../../../hooks/useIsMobile'
import '../insurance-claim-form.css'

function parseId(raw: string | undefined): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

function companyNames(caseRow: ClaimCaseRecord): string {
  const reqs = caseRow.requests?.length ? caseRow.requests : caseRow.requestSummaries ?? []
  const names = reqs.map((r) => r.companyName).filter(Boolean)
  return names.length > 0 ? names.join(', ') : '보험회사 미선택'
}

export default function ClaimCustomerManagePage() {
  const { token } = useAuth()
  const reclaimModalVariant = useIsMobile() ? 'mobile' : 'pc'
  const navigate = useNavigate()
  const { customerId: customerIdParam } = useParams()
  const customerId = parseId(customerIdParam)

  const [customerName, setCustomerName] = useState('')
  const [cases, setCases] = useState<ClaimCaseRecord[]>([])
  const [legacy, setLegacy] = useState<ClaimCaseRecord[]>([])
  const [appRequestCount, setAppRequestCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [reclaimTarget, setReclaimTarget] = useState<ClaimCaseRecord | null>(null)
  const [reclaimLegacy, setReclaimLegacy] = useState(false)

  const resetLocal = useCallback(() => {
    setCases([])
    setLegacy([])
    setCustomerName('')
    setMessage('')
  }, [])

  const load = useCallback(async () => {
    if (!token || customerId == null) return
    setLoading(true)
    setMessage('')
    try {
      const [customer, list, app] = await Promise.all([
        getCustomerById(token, customerId),
        listCustomerClaimCases(token, customerId),
        listCustomerClaimAppRequests(token, customerId).catch(() => ({ requests: [] })),
      ])
      setCustomerName(customer?.name ?? `고객 #${customerId}`)
      setCases(list.cases)
      setLegacy(list.legacyRequests as ClaimCaseRecord[])
      setAppRequestCount(app.requests.length)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '불러오기 실패')
    } finally {
      setLoading(false)
    }
  }, [token, customerId])

  useEffect(() => {
    resetLocal()
    if (customerId == null) return
    void load()
    return () => resetLocal()
  }, [customerId, load, resetLocal])

  const startNewClaim = () => {
    if (customerId != null) navigate(`/insurance-claim/cases/new?customerId=${customerId}`)
  }

  const handleImportApp = async (customerClaimRequestId: number) => {
    if (!token || customerId == null) return
    setBusy(true)
    try {
      const { case: created } = await createClaimCase(token, {
        customerId,
        entryType: 'customer_app',
        customerClaimRequestId,
      })
      setImportOpen(false)
      navigate(`/insurance-claim/cases/${created.id}`)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '고객앱 청구 연결 실패')
    } finally {
      setBusy(false)
    }
  }

  const allRows = useMemo(() => {
    const mappedLegacy = legacy.map((r) => ({
      ...r,
      legacy: true,
    }))
    return [...cases, ...mappedLegacy].sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt) || b.id - a.id,
    )
  }, [cases, legacy])

  if (customerId == null) {
    return (
      <ClaimPageShell title="고객별 통합 이력">
        <p>잘못된 고객 ID입니다.</p>
      </ClaimPageShell>
    )
  }

  return (
    <ClaimPageShell
      title={`${customerName} · 고객별 통합 이력`}
      subtitle="PDF 다운로드는 보험회사 접수·지급 완료를 뜻하지 않습니다."
      className="insurance-claim-customer-manage-page"
    >

      <div className="claim-case-manage__actions">
        <FormButton htmlType="button" variant="primary" disabled={busy} onClick={() => void startNewClaim()}>
          신규 청구
        </FormButton>
        <FormButton
          htmlType="button"
          variant="secondary"
          disabled={busy || appRequestCount === 0}
          onClick={() => setImportOpen(true)}
        >
          고객 청구 불러오기 ({appRequestCount})
        </FormButton>
      </div>

      {message ? <p className="claim-case-step__error">{message}</p> : null}
      {loading ? <p>불러오는 중…</p> : null}

      <section className="claim-case-manage__history">
        <div className="claim-history-line"><h2>청구 이력</h2>{!loading && <span>총 {allRows.length}건</span>}</div>
        {allRows.length === 0 && !loading ? <p>작성한 청구 건이 없습니다.</p> : null}
        <ul className="claim-case-manage__list">
          {allRows.map((row) => {
            const id = row.id
            const isLegacy = Boolean((row as { legacy?: boolean }).legacy)
            const claimData = row.commonData?.claimData ?? {}
            const summaryText = String(claimData.claimDescription ?? claimData.description ?? claimData.claim_content ?? '').slice(0, 80)
            const inProgress = ['draft', 'signature_pending', 'ready'].includes(row.status)
            const canResume = inProgress && !isLegacy

            return (
              <li key={`${isLegacy ? 'legacy' : 'case'}-${id}`} className="claim-case-manage__item">
                <div className="claim-case-manage__item-main">
                  <div className="claim-history-line">
                    <strong>{companyNames(row)}{claimData.claimType ? ` · ${claimTypeLabel(claimData.claimType)}` : ''}</strong>
                    <span className="claim-badge">{caseStatusLabel(row.status)}</span>
                  </div>
                  {row.createdAt && <p>작성일 {formatKstDateDisplay(row.createdAt)}</p>}
                  {row.appSubmittedAt && <p>고객앱 접수일 {formatKstDateDisplay(row.appSubmittedAt)}</p>}
                  {summaryText && <p className="claim-history-summary">{summaryText}</p>}
                  <div className="claim-case-manage__badges">
                    {row.entryType === 'reclaim' && <span className="claim-badge">재청구</span>}
                    {row.sourceCaseId ? <span className="claim-badge">원본 연결</span> : null}
                    {isLegacy && <span className="claim-badge">레거시</span>}
                  </div>
                  <p>{[
                    row.attachmentsCount != null || row.attachments ? `첨부 ${row.attachmentsCount ?? row.attachments?.length}개` : '',
                    row.updatedAt ? `최종 수정 ${formatKstDateDisplay(row.updatedAt)}` : '',
                  ].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="claim-case-manage__item-actions">
                  {isLegacy ? (
                    <>
                      <Link to={`/insurance-claim/requests/${id}`}>{inProgress ? '이어서 작성' : '상세보기'}</Link>
                      {!inProgress ? (
                      <FormButton
                        htmlType="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setReclaimTarget(row)
                          setReclaimLegacy(true)
                        }}
                      >
                        재청구
                      </FormButton>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {canResume ? (
                        <FormButton
                          htmlType="button"
                          variant="primary"
                          size="sm"
                          onClick={() => navigate(`/insurance-claim/cases/${id}`)}
                        >
                          이어서 작성
                        </FormButton>
                      ) : (
                        <FormButton
                          htmlType="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/insurance-claim/cases/${id}/detail`)}
                        >
                          상세보기
                        </FormButton>
                      )}
                      {!canResume ? (
                      <FormButton
                        htmlType="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setReclaimTarget(row)
                          setReclaimLegacy(false)
                        }}
                      >
                        재청구
                      </FormButton>
                      ) : null}
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      <ClaimCustomerAppImportModal
        open={importOpen}
        token={token ?? ''}
        customerId={customerId}
        busy={busy}
        onClose={() => setImportOpen(false)}
        onImport={(requestId) => void handleImportApp(requestId)}
      />
      {token ? (
        <ClaimCaseReclaimModal
          open={reclaimTarget != null}
          onClose={() => setReclaimTarget(null)}
          token={token}
          source={reclaimTarget}
          isLegacy={reclaimLegacy}
          variant={reclaimModalVariant}
        />
      ) : null}
    </ClaimPageShell>
  )
}