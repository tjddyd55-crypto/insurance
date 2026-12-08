import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { FormButton } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import { downloadClaimBundle, getClaimRequest, type ClaimRequestDraft } from '../api/claimRequestsApi'
import { reclaimLegacyRequestAsCase } from '../api/claimCasesApi'
import ClaimPageShell from '../components/ClaimPageShell'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'
import '../insurance-claim-form.css'

const STATUS_LABELS: Record<string, string> = {
  draft: '초안',
  generated: '생성 완료',
  completed: '완료',
  failed: '실패',
}

function parseRequestId(raw: string | undefined): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

export default function ClaimLegacyRequestPage() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const { id: idParam } = useParams()
  const requestId = parseRequestId(idParam)

  const [request, setRequest] = useState<ClaimRequestDraft | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState(false)

  const load = useCallback(async () => {
    if (!token || requestId == null) return
    setLoading(true)
    setError('')
    try {
      const { request: row } = await getClaimRequest(token, requestId)
      setRequest(row)
    } catch (e) {
      setError(e instanceof Error ? e.message : '청구 내역을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token, requestId])

  useEffect(() => {
    setRequest(null)
    if (requestId == null) return
    void load()
  }, [requestId, load])

  const handleReclaim = async () => {
    if (!token || requestId == null) return
    setBusy(true)
    setError('')
    try {
      const { case: created } = await reclaimLegacyRequestAsCase(token, requestId)
      navigate(`/insurance-claim/cases/${created.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '다시 청구하기에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async () => {
    if (!token || requestId == null) return
    setDownloading(true)
    try {
      await downloadClaimBundle(token, requestId)
    } catch (e) {
      setError(e instanceof Error ? e.message : '다운로드에 실패했습니다.')
    } finally {
      setDownloading(false)
    }
  }

  if (requestId == null) {
    return (
      <ClaimPageShell title="청구 내역">
        <p>잘못된 청구 ID입니다.</p>
      </ClaimPageShell>
    )
  }

  if (!loading && request?.caseId != null) {
    return <Navigate to={`/insurance-claim/cases/${request.caseId}/detail`} replace />
  }

  const insured = request?.insuredSnapshot ?? {}
  const companyName = request?.insuranceCompanyName ?? `보험사 #${request?.insuranceCompanyId ?? ''}`

  return (
    <ClaimPageShell title="레거시 청구 내역" subtitle="새 통합 양식으로 다시 청구할 수 있습니다.">
      {loading ? <p>불러오는 중…</p> : null}
      {error ? <p className="claim-case-step__error">{error}</p> : null}

      {request ? (
        <section className="claim-legacy-request-summary">
          <dl className="claim-detail-kv-list">
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">고객</span>
              <span className="claim-detail-kv__value">{insured.name?.trim() || '—'}</span>
            </div>
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">보험회사</span>
              <span className="claim-detail-kv__value">{companyName}</span>
            </div>
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">상태</span>
              <span className="claim-detail-kv__value">{STATUS_LABELS[request.status] ?? request.status}</span>
            </div>
            <div className="claim-detail-kv">
              <span className="claim-detail-kv__label">작성일</span>
              <span className="claim-detail-kv__value">{formatKstDateDisplay(request.createdAt ?? null)}</span>
            </div>
          </dl>

          <div className="claim-case-detail__actions">
            {request.status !== 'draft' ? (
              <FormButton
                htmlType="button"
                variant="secondary"
                loading={downloading}
                onClick={() => void handleDownload()}
              >
                생성 문서 다운로드
              </FormButton>
            ) : null}
            <FormButton htmlType="button" variant="primary" loading={busy} onClick={() => void handleReclaim()}>
              새 양식으로 다시 청구
            </FormButton>
          </div>
        </section>
      ) : null}
    </ClaimPageShell>
  )
}