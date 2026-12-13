import FaxPanel from '../../insurance-claim/components/FaxPanel'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FormButton, FormSelect } from '../../../components/form'
import { StatusMessage } from '../../../components/feedback'
import { formatKstDateDisplay, formatKstDateTimeDisplay } from '../../../utils/displayDateTime'
import { getClaimCase, listCustomerClaimCases, type ClaimCaseRecord } from '../../insurance-claim/api/claimCasesApi'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../../insurance-claim/components/ClaimDocumentViewer'
import { caseStatusLabel, claimTypeLabel } from '../../insurance-claim/utils/claimCaseHelpers'
import {
  buildClaimCaseDocumentPreviewFetcher,
  downloadClaimCaseStoredDocument,
} from '../../insurance-claim/utils/claimCaseDocumentDownload'

type HistoryRow = {
  key: string
  id: number
  createdAt: string
  status: string
  companies: string
  claimType?: string
  fileCount: number
  documents: { id: number; name: string }[]
  editUrl?: string
  detailUrl: string
}

type LegacyRow = Awaited<ReturnType<typeof listCustomerClaimCases>>['legacyRequests'][number] & {
  createdAt?: string
  insuranceCompanyName?: string | null
  selectedCustomerAttachmentIds?: number[]
  additionalAttachmentMetadata?: unknown[]
}

function toHistoryRow(row: ClaimCaseRecord): HistoryRow {
  const requests = row.requests ?? row.requestSummaries ?? []
  return {
    key: `case-${row.id}`,
    id: row.id,
    createdAt: row.createdAt,
    status: row.status,
    companies: requests.map((request) => request.companyName).filter(Boolean).join(', ') || '미선택',
    claimType: row.commonData?.claimData?.claimType,
    fileCount: row.attachmentsCount ?? row.attachments?.length ?? 0,
    documents: requests.filter((request) => request.generated && !request.pdfStale)
      .map((request) => ({ id: request.id, name: `${request.companyName || '보험회사'} 청구서` })),
    editUrl: row.editable ? `/insurance-claim/cases/${row.id}` : undefined,
    detailUrl: `/insurance-claim/cases/${row.id}/detail`,
  }
}

function toLegacyRow(row: LegacyRow): HistoryRow {
  const url = `/insurance-claim/requests/${row.id}`
  return {
    key: `legacy-${row.id}`, id: row.id, createdAt: row.createdAt ?? '', status: row.status,
    companies: row.insuranceCompanyName || ('companyName' in row ? row.companyName : null) || '미선택',
    claimType: 'claimData' in row ? row.claimData?.claimType : undefined,
    fileCount: (row.selectedCustomerAttachmentIds?.length ?? 0) + (row.additionalAttachmentMetadata?.length ?? 0),
    documents: [], detailUrl: url,
    editUrl: ['draft', 'signature_pending', 'ready'].includes(row.status) ? url : undefined,
  }
}

export function useCustomerClaimHistory(token: string | null | undefined, customerId: number | null) {
  const [rows, setRows] = useState<HistoryRow[]>([])
  const [loading, setLoading] = useState(Boolean(customerId))
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!token || !customerId) return
    let current = true
    setLoading(true)
    setError('')
    listCustomerClaimCases(token, customerId).then(({ cases, legacyRequests }) => {
      if (current) setRows([...cases.map(toHistoryRow), ...legacyRequests.map(toLegacyRow)])
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : '청구내역을 불러오지 못했습니다.')
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [token, customerId, revision])
  return { rows, loading, error, refresh: () => setRevision((value) => value + 1) }
}

export default function CustomerClaimHistoryPanel({
  token, customerId, history,
}: {
  token: string
  customerId: number
  history: ReturnType<typeof useCustomerClaimHistory>
}) {
  const [selectedKey, setSelectedKey] = useState('')
  const [status, setStatus] = useState('')
  const [ascending, setAscending] = useState(false)
  const [sources, setSources] = useState<ClaimDocumentViewerSource[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rows = history.rows.filter((row) => !status || row.status === status)
    .sort((a, b) => (ascending ? 1 : -1) * (a.createdAt.localeCompare(b.createdAt) || a.id - b.id))
  const selected = rows.find((row) => row.key === selectedKey) ?? rows[0]
  const detailId = selected?.key.startsWith('case-') ? selected.id : null
  const [detail, setDetail] = useState<ClaimCaseRecord | null>(null)
  const [detailError, setDetailError] = useState('')
  useEffect(() => {
    setDetail(null)
    setDetailError('')
    if (detailId == null) return
    let current = true
    getClaimCase(token, detailId).then(({ case: result }) => {
      if (!current) return
      if (result.id !== detailId || result.customerId !== customerId) {
        throw new Error('선택한 고객의 청구 상세를 확인할 수 없습니다.')
      }
      setDetail(result)
    }).catch((reason: unknown) => {
      if (current) setDetailError(reason instanceof Error ? reason.message : '청구 상세를 불러오지 못했습니다.')
    })
    return () => { current = false }
  }, [token, customerId, detailId, history.rows])
  // 목록 요약에는 PDF 최신 여부가 없으므로 다운로드는 상세 응답을 기준으로 제공한다.
  const currentDetail = detail?.id === detailId ? detail : null
  const documents = currentDetail ? toHistoryRow(currentDetail).documents : []

  const download = async (caseId: number, requestId: number) => {
    setBusy(true)
    setError('')
    try {
      await downloadClaimCaseStoredDocument(token, caseId, requestId, 'full')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '다운로드에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="customer-claim-panel__tools">
      <FormSelect aria-label="청구 상태" value={status} onChange={(event) => setStatus(event.target.value)}
        options={[{ value: '', label: '전체 상태' }, ...Array.from(new Set(history.rows.map((row) => row.status)),
          (value) => ({ value, label: caseStatusLabel(value) }))]} />
      <FormSelect aria-label="청구 정렬" value={ascending ? 'asc' : 'desc'}
        onChange={(event) => setAscending(event.target.value === 'asc')}
        options={[{ value: 'desc', label: '최근 작성순' }, { value: 'asc', label: '오래된 작성순' }]} />
      <FormButton variant="secondary" size="sm" onClick={history.refresh} disabled={history.loading}>새로고침</FormButton>
      <Link className="button button--secondary customer-claim-panel__new"
        to={`/insurance-claim/cases/new?customerId=${customerId}`}>신규 청구</Link>
    </div>
    <StatusMessage tone="error" message={history.error || error} />
    <div className="customer-claim-panel__grid">
      <div className="customer-claim-panel__card">
        {history.loading ? <p>불러오는 중…</p> : null}
        <table aria-label="청구내역">
          <thead><tr><th scope="col">작성일 / 보험회사</th><th scope="col">파일</th><th scope="col">상태</th></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.key} data-selected={selected?.key === row.key}>
              <td>
                <button type="button" className="customer-claim-panel__row-select" aria-pressed={selected?.key === row.key} onClick={() => setSelectedKey(row.key)}>
                  <strong>{formatKstDateDisplay(row.createdAt)} · {row.companies}</strong>
                  <small>청구 #{row.id}</small>
                </button>
              </td>
              <td>{row.id === detailId && row.key === selected?.key && documents.length ? `PDF ${documents.length}개` : `첨부 ${row.fileCount}개`}</td>
              <td><span className="customer-claim-panel__badge" data-positive={row.documents.length > 0}>{caseStatusLabel(row.status)}</span></td>
            </tr>
          ))}</tbody>
        </table>
        <p>{rows.length ? `총 ${rows.length}건` : !history.loading && '작성한 청구가 없습니다.'}</p>
      </div>
      <section className="customer-claim-panel__card" aria-label="청구내역 상세">
        <h3>청구내역 상세</h3>
        {selected ? <>
          <span className="customer-claim-panel__badge" data-positive={selected.documents.length > 0}>{caseStatusLabel(selected.status)}</span>
          <dl>
            <dt>작성일시</dt><dd>{formatKstDateTimeDisplay(selected.createdAt, '—')}</dd>
            <dt>보험회사 / 사고 유형</dt><dd>{selected.companies} · {claimTypeLabel(selected.claimType)}</dd>
          </dl>
          {detailId != null && !currentDetail && !detailError ? <p>최종 PDF 확인 중…</p> : null}
          <StatusMessage tone="error" message={detailError} />{currentDetail && <FaxPanel key={selected.id} token={token} id={selected.id} />}
          {currentDetail?.requests.some((request) => request.pdfStale) ? <p>청구 정보가 변경되었습니다. 최신 PDF를 생성해 주세요.</p> : null}
          {documents.length > 0 ? <div className="customer-claim-panel__files">
            <h4>최종 PDF {documents.length}개</h4>
            {documents.map((document) => (
              <div className="customer-claim-panel__card" key={document.id}>
                <strong>{document.name}.pdf</strong>
                <div className="customer-claim-panel__tools">
                  <FormButton variant="secondary" size="sm" onClick={() => setSources([{
                    kind: 'pdf', title: document.name,
                    fetchBlob: buildClaimCaseDocumentPreviewFetcher(token, selected.id, document.id, 'full'),
                  }])}>열기</FormButton>
                  <FormButton variant="secondary" size="sm" disabled={busy}
                    onClick={() => void download(selected.id, document.id)}>다운로드</FormButton>
                </div>
              </div>
            ))}
          </div> : null}
          <Link className="button button--secondary customer-claim-panel__continue"
            to={selected.editUrl ?? selected.detailUrl}>{selected.editUrl ? '이어서 작성' : '상세 확인'}</Link>
          <small>PDF 생성은 보험회사 제출 완료와 구분됩니다.</small>
        </> : <p>청구를 선택해 주세요.</p>}
      </section>
    </div>
    <ClaimDocumentViewer open={sources.length > 0} onClose={() => setSources([])} sources={sources} />
  </>
}
