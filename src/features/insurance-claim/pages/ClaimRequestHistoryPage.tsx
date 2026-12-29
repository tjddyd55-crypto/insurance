import { FormDialog } from '../../../components/dialog'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ClaimCaseReclaimModal from '../components/ClaimCaseReclaimModal'
import { apiRequest } from '../../../lib/apiClient'
import { FormButton } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import {
  deleteClaimRequest,
  downloadClaimBundle,
  listClaimRequests,
  type ClaimRequestDraft,
} from '../api/claimRequestsApi'
import { deleteClaimCase, getClaimCase, type ClaimCaseRecord } from '../api/claimCasesApi'
import ClaimPageShell from '../components/ClaimPageShell'
import useIsMobile from '../../../hooks/useIsMobile'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'
import {
  CLAIM_HISTORY_STATE_LABELS,
  claimHistoryCanReclaim,
  claimHistoryHasFinalPdf,
  claimHistoryStateBadgeClass,
  deriveClaimHistoryState,
  type ClaimHistoryState,
} from '../utils/claimHistoryStatus'
import '../insurance-claim-form.css'

type DeleteTarget = { id: number; caseId?: number | null; canDelete?: boolean }

type UnassignedCompanyDraft = {
  canDelete?: boolean
  id: number
  customerId: number
  customerName: string
  status: string
  createdAt: string
  updatedAt: string
  claimType: string | null
  summary: string
  attachmentCount: number
}

type GroupedClaimCase = {
  key: string
  primary: ClaimRequestDraft
  requestRows: ClaimRequestDraft[]
  requestStatuses: string[]
  requestFaxStatuses: (string | null | undefined)[]
  companies: string[]
  caseEditable?: boolean
  createdAt: string
  updatedAt: string
}

const CLAIM_TYPE_LABELS: Record<string, string> = {
  disease: '질병',
  injury: '상해',
  traffic: '교통사고',
}

function formatClaimType(raw: string | undefined): string {
  const key = String(raw ?? '').trim()
  return CLAIM_TYPE_LABELS[key] ?? (key || '—')
}

function groupClaimRows(rows: ClaimRequestDraft[]): GroupedClaimCase[] {
  const map = new Map<string, GroupedClaimCase>()
  for (const row of rows) {
    const key = row.caseId != null ? `case-${row.caseId}` : `request-${row.id}`
    if (!map.has(key)) {
      map.set(key, {
        key,
        primary: row,
        requestRows: [],
        requestStatuses: [],
        requestFaxStatuses: [],
        companies: [],
        caseEditable: row.caseEditable,
        createdAt: row.createdAt ?? '',
        updatedAt: row.updatedAt || row.createdAt || '',
      })
    }
    const grouped = map.get(key)!
    grouped.requestRows.push(row)
    const companyLabel =
      row.insuranceCompanyName?.trim() ||
      (row.insuranceCompanyId != null ? String(row.insuranceCompanyId) : '')
    if (companyLabel && !grouped.companies.includes(companyLabel)) {
      grouped.companies.push(companyLabel)
    }
    grouped.requestStatuses.push(row.status)
    grouped.requestFaxStatuses.push(row.faxStatus)
    const updatedAt = row.updatedAt || row.createdAt || ''
    if (updatedAt.localeCompare(grouped.updatedAt) > 0) {
      grouped.updatedAt = updatedAt
    }
    const createdAt = row.createdAt ?? ''
    if (createdAt && (!grouped.createdAt || createdAt.localeCompare(grouped.createdAt) < 0)) {
      grouped.createdAt = createdAt
    }
  }
  return [...map.values()]
}

export default function ClaimRequestHistoryPage() {
  const { token } = useAuth()
  const reclaimModalVariant = useIsMobile() ? 'mobile' : 'pc'
  const [searchParams] = useSearchParams()
  const draftOnly = searchParams.get('status') === 'draft'
  const [rows, setRows] = useState<ClaimRequestDraft[]>([])
  const [drafts, setDrafts] = useState<UnassignedCompanyDraft[]>([])
  const [message, setMessage] = useState('')
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [reclaimSource, setReclaimSource] = useState<ClaimCaseRecord | null>(null)
  const [reclaimLegacy, setReclaimLegacy] = useState(false)
  const [reclaimLoadingKey, setReclaimLoadingKey] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!token) {
      return
    }
    try {
      const [res, draftResult] = await Promise.all([
        listClaimRequests(token),
        apiRequest<{ drafts: UnassignedCompanyDraft[] }>('/api/insurance-claim/drafts-without-companies', { token }),
      ])
      setDrafts(draftResult.drafts)
      setRows([...res.requests].sort((a, b) =>
        (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '') || b.id - a.id,
      ))
      setMessage('')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '청구 내역을 불러오지 못했습니다.')
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const download = async (id: number) => {
    if (!token) {
      return
    }
    setDownloadingId(id)
    try {
      await downloadClaimBundle(token, id)
      setMessage('')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '다운로드에 실패했습니다.')
    } finally {
      setDownloadingId(null)
    }
  }

  const [target, setTarget] = useState<DeleteTarget | null>(null)
  const remove = async () => {
    if (!token || !target?.canDelete || deletingId != null) return
    setDeletingId(target.id)
    try {
      if (target.caseId != null) await deleteClaimCase(token, target.caseId)
      else await deleteClaimRequest(token, target.id)
      setRows(prev => prev.filter(row => target.caseId != null ? row.caseId !== target.caseId : row.id !== target.id))
      setDrafts(prev => prev.filter(row => row.id !== target.caseId))
      setMessage('청구 내역이 삭제되었습니다.')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '청구 내역 삭제에 실패했습니다.')
    } finally {
      setTarget(null)
      setDeletingId(null)
    }
  }

  const deleteButton = (row: DeleteTarget) => row.canDelete === true && (
    <FormButton variant="danger" size="sm" onClick={() => setTarget(row)}>삭제</FormButton>
  )

  const resolveHistoryState = (group: {
    requestStatuses: string[]
    requestFaxStatuses: (string | null | undefined)[]
    caseEditable?: boolean
    caseStatus?: string
    caseId?: number | null
  }): ClaimHistoryState => deriveClaimHistoryState({
    statuses: group.requestStatuses,
    faxStatuses: group.requestFaxStatuses,
    caseEditable: group.caseId != null ? group.caseEditable : undefined,
    caseStatus: group.caseStatus,
  })

  const openReclaim = async (group: GroupedClaimCase) => {
    if (!token) return
    const row = group.primary
    setReclaimLoadingKey(group.key)
    setMessage('')
    try {
      if (row.caseId != null) {
        const { case: claimCase } = await getClaimCase(token, row.caseId)
        setReclaimLegacy(false)
        setReclaimSource(claimCase)
      } else {
        const attachmentCount = group.requestRows.reduce(
          (sum, requestRow) =>
            sum
            + (requestRow.selectedCustomerAttachmentIds?.length ?? 0)
            + (requestRow.additionalAttachmentMetadata?.length ?? 0),
          0,
        )
        const legacyAsCase: ClaimCaseRecord = {
          id: row.id,
          gaId: 0,
          customerId: row.customerId,
          createdBy: '',
          entryType: 'new',
          sourceCaseId: null,
          sourceRequestId: row.id,
          customerClaimRequestId: null,
          status: row.status,
          commonData: {
            insured: {
              name: row.insuredSnapshot?.name ?? row.customerName ?? '',
              ssn: row.insuredSnapshot?.ssn ?? '',
              phone: row.insuredSnapshot?.phone ?? '',
            },
            contractorMode: 'same',
            contractor: { name: '', ssn: '', phone: '' },
            beneficiaryMode: 'insured',
            beneficiary: { name: '', ssn: '', phone: '' },
            claimData: row.claimData ?? {},
            paymentData: row.paymentData ?? {},
          },
          attachments: [],
          attachmentsCount: attachmentCount,
          createdAt: row.createdAt ?? '',
          updatedAt: row.updatedAt ?? '',
          appSubmittedAt: null,
          requests: group.requestRows.map((requestRow) => ({
            id: requestRow.id,
            insuranceCompanyId: requestRow.insuranceCompanyId ?? 0,
            companyName: requestRow.insuranceCompanyName ?? null,
            companyType: null,
            status: requestRow.status,
            faxStatus: requestRow.faxStatus ?? 'not_ready',
            downloadCount: 0,
            generated: ['generated', 'downloaded', 'fax_ready', 'fax_sent'].includes(requestRow.status),
            companyOverrides: {},
          })),
        }
        setReclaimLegacy(true)
        setReclaimSource(legacyAsCase)
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '재청구 정보를 불러오지 못했습니다.')
    } finally {
      setReclaimLoadingKey(null)
    }
  }

  const renderGroupedActions = (group: GroupedClaimCase, actionClassName: string) => {
    const row = group.primary
    const state = resolveHistoryState({ ...group, caseId: row.caseId })
    const hasFinalPdf = claimHistoryHasFinalPdf(group.requestStatuses)
    const downloadRow = group.requestRows.find((requestRow) =>
      claimHistoryHasFinalPdf([requestRow.status]),
    )
    const downloadId = downloadRow?.id ?? row.id
    const reclaimBusy = reclaimLoadingKey === group.key

    if (state === 'writing') {
      return (
        <div className={actionClassName}>
          <Link
            className="button button--secondary"
            to={
              row.caseId != null
                ? `/insurance-claim/cases/${row.caseId}`
                : `/insurance-claim/requests/${row.id}`
            }
          >
            이어서 작성
          </Link>
          {deleteButton({ id: row.id, caseId: row.caseId, canDelete: row.canDelete })}
        </div>
      )
    }

    return (
      <div className={actionClassName}>
        {claimHistoryCanReclaim(state) ? (
          <FormButton
            htmlType="button"
            variant="secondary"
            size="sm"
            loading={reclaimBusy}
            onClick={() => void openReclaim(group)}
          >
            재청구
          </FormButton>
        ) : null}
        {hasFinalPdf ? (
          <FormButton
            htmlType="button"
            variant="secondary"
            size="sm"
            disabled={downloadingId === downloadId}
            onClick={() => void download(downloadId)}
          >
            {downloadingId === downloadId ? '다운로드 중…' : '다운로드'}
          </FormButton>
        ) : null}
        {deleteButton({ id: row.id, caseId: row.caseId, canDelete: row.canDelete })}
      </div>
    )
  }

  const renderInsuredName = (row: ClaimRequestDraft) => {
    const insuredName = row.customerName?.trim() || row.insuredSnapshot?.name?.trim() || '수동 입력'
    const isManual = row.customerId == null
    if (row.customerId != null) {
      return (
        <Link
          className="insurance-claim-history__customer-link"
          to={`/insurance-claim/customers/${row.customerId}`}
        >
          {insuredName}
        </Link>
      )
    }
    return (
      <>
        {insuredName}
        {isManual ? <span className="insurance-claim-history__manual-tag">수동 입력</span> : null}
      </>
    )
  }

  const listRows = useMemo(
    () => (draftOnly ? rows.filter((row) => row.status === 'draft') : rows),
    [draftOnly, rows],
  )
  const listDrafts = useMemo(
    () => (draftOnly ? drafts.filter((draft) => draft.status === 'draft') : drafts),
    [draftOnly, drafts],
  )
  const groupedCases = useMemo(
    () => groupClaimRows(listRows),
    [listRows],
  )
  const assignedCases = new Set(listRows.map(row => row.caseId))

  const entries = [
    ...groupedCases.map((group) => {
      const row = group.primary
      const state = resolveHistoryState({
        ...group,
        caseId: row.caseId,
      })
      const attachmentCount = group.requestRows.reduce(
        (sum, requestRow) =>
          sum
          + (requestRow.selectedCustomerAttachmentIds?.length ?? 0)
          + (requestRow.additionalAttachmentMetadata?.length ?? 0),
        0,
      )
      return {
        key: group.key,
        customer: renderInsuredName(row),
        company: group.companies.join(' · ') || '—',
        type: row.claimData?.claimType,
        summary: row.claimData?.claimDescription || row.claimData?.description,
        count: attachmentCount,
        historyState: state,
        createdAt: group.createdAt,
        updatedAt: group.updatedAt,
        actions: (className: string) => renderGroupedActions(group, className),
      }
    }),
    ...listDrafts.filter(draft => !assignedCases.has(draft.id)).map(draft => {
      const state = resolveHistoryState({
        requestStatuses: [],
        requestFaxStatuses: [],
        caseStatus: draft.status,
      })
      return {
        key: `case-${draft.id}`,
        customer:
          draft.customerId != null ? (
            <Link
              className="insurance-claim-history__customer-link"
              to={`/insurance-claim/customers/${draft.customerId}`}
            >
              {draft.customerName}
            </Link>
          ) : (
            draft.customerName
          ),
        company: '미선택',
        type: draft.claimType ?? undefined,
        summary: draft.summary,
        count: draft.attachmentCount,
        historyState: state,
        createdAt: draft.createdAt,
        updatedAt: draft.updatedAt,
        actions: (className: string) => (
          <div className={className}>
            <Link className="button button--secondary" to={`/insurance-claim/cases/${draft.id}`}>
              이어서 작성
            </Link>
            {deleteButton({ ...draft, caseId: draft.id })}
          </div>
        ),
      }
    }),
  ].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))

  const columns = ['고객명', '보험회사', '청구유형', '청구 요약', '첨부', '상태', '작성일', '최종 수정일']
  const values = (entry: typeof entries[number]) => [
    entry.customer,
    entry.company,
    formatClaimType(entry.type),
    entry.summary || '—',
    `${entry.count}개`,
    <span key={entry.key} className={claimHistoryStateBadgeClass(entry.historyState)}>
      {CLAIM_HISTORY_STATE_LABELS[entry.historyState]}
    </span>,
    formatKstDateDisplay(entry.createdAt, '—'),
    formatKstDateDisplay(entry.updatedAt, '—'),
  ]

  return (
    <ClaimPageShell className="page--with-back insurance-claim-history insurance-claim-history-page">
      {token ? (
        <ClaimCaseReclaimModal
          open={reclaimSource != null}
          onClose={() => setReclaimSource(null)}
          token={token}
          source={reclaimSource}
          isLegacy={reclaimLegacy}
          variant={reclaimModalVariant}
        />
      ) : null}
      {target && <FormDialog open closeOnEsc title="청구내역을 삭제하시겠습니까?"
        onClose={() => { if (deletingId == null) setTarget(null) }}
        footer={<>
          <FormButton variant="secondary" disabled={deletingId != null} onClick={() => setTarget(null)}>취소</FormButton>
          <FormButton variant="danger" loading={deletingId != null} onClick={() => void remove()}>삭제</FormButton>
        </>}>
        {target.caseId != null && <p>이 청구에 포함된 모든 보험회사의 내역이 함께 삭제됩니다.</p>}
        <p>고객정보와 고객앱 원본 접수 자료는 유지됩니다.</p>
      </FormDialog>}
      {message ? <p className="insurance-claim-history__message" role="alert">{message}</p> : null}
      {entries.length === 0 ? <p className="insurance-claim-history__empty">아직 작성한 보험청구가 없습니다.</p> : (
        <>
          <div className="insurance-claim-history__table-wrap">
            <table className="insurance-claim-history__table" aria-label="청구내역">
              <thead><tr>{[...columns, '작업'].map(column => <th key={column}>{column}</th>)}</tr></thead>
              <tbody>{entries.map(entry => (
                <tr key={entry.key}>
                  {values(entry).map((value, index) => <td key={columns[index]}>
                    {index < 2 || index === 3 ? <div
                      className={index === 3 ? 'insurance-claim-history__summary-cell' : 'insurance-claim-history__single-line'}
                      title={index === 3 ? String(entry.summary ?? '') : index === 1 ? String(entry.company) : undefined}>{value}</div> : value}
                  </td>)}
                  <td>{entry.actions('insurance-claim-history__actions')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="insurance-claim-history__card-list">
            {entries.map(entry => (
              <article key={entry.key} className="insurance-claim-history__card">
                {values(entry).map((value, index) => (
                  <div key={columns[index]} className="insurance-claim-history__card-row">
                    <span className="insurance-claim-history__card-label">{columns[index]}</span>
                    <span className="insurance-claim-history__card-value">{value}</span>
                  </div>
                ))}
                {entry.actions('insurance-claim-history__card-actions')}
              </article>
            ))}
          </div>
        </>
      )}
    </ClaimPageShell>
  )
}
