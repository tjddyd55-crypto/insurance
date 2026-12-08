import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FormButton } from '../../../components/form'
import { BaseDialog } from '../../../components/dialog/BaseDialog'
import {
  postClaimCaseResendSame,
  reclaimClaimCase,
  reclaimLegacyRequestAsCase,
  type ClaimCaseRecord,
} from '../api/claimCasesApi'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'

type Props = {
  open: boolean
  onClose: () => void
  token: string
  source: ClaimCaseRecord | null
  isLegacy?: boolean
}

function companyList(row: ClaimCaseRecord | null): string {
  const reqs = row?.requests ?? row?.requestSummaries ?? []
  return reqs.map((r) => r.companyName).filter(Boolean).join(', ') || '—'
}

export default function ClaimCaseReclaimModal({ open, onClose, token, source, isLegacy }: Props) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const attachmentCount = source?.attachmentsCount ?? source?.attachments?.length ?? 0
  const generatedRequests =
    source?.requests?.filter((r) => r.generated || r.status === 'generated' || r.status === 'downloaded') ?? []

  const runReclaim = async () => {
    if (!source) return
    setBusy(true)
    setError('')
    try {
      const result = isLegacy
        ? await reclaimLegacyRequestAsCase(token, source.id)
        : await reclaimClaimCase(token, source.id)
      onClose()
      navigate(`/insurance-claim/cases/${result.case.id}?step=companies`, {
        state: { previousCompanyIds: result.previousCompanyIds },
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '재청구 생성에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const runResendSame = async (requestId: number) => {
    if (!source) return
    setBusy(true)
    setError('')
    try {
      const result = await postClaimCaseResendSame(token, source.id, requestId)
      onClose()
      navigate(`/insurance-claim/cases/${result.case.id}/detail`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '동일 서류 재사용에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BaseDialog open={open} onClose={onClose} panelPreset="largeForm" closeOnBackdrop={false} ariaLabel="재청구">
      <div className="claim-case-reclaim-modal">
        <h3 className="claim-case-reclaim-modal__title">재청구</h3>
        {source ? (
          <>
            <p className="claim-case-reclaim-modal__origin">
              <strong>원본 청구</strong> {formatKstDateDisplay(source.createdAt)} · {companyList(source)} · 첨부{' '}
              {attachmentCount}개 유지
            </p>
            <p className="claim-case-reclaim-modal__note">기존 청구 원본은 변경하지 않습니다.</p>
            <p className="claim-case-reclaim-modal__warn">보험회사 변경 시 필요한 서명 다시 받기</p>
            {error ? <p className="claim-case-step__error">{error}</p> : null}
            <h4>다른 보험회사에도 청구</h4>
            <FormButton htmlType="button" variant="primary" loading={busy} onClick={() => void runReclaim()}>
              보험회사 새로 선택
            </FormButton>
            {generatedRequests.length > 0 ? (
              <>
                <h4>동일 서류 재사용</h4>
                <p className="claim-case-reclaim-modal__hint">
                  서명 완료된 기존 PDF를 그대로 사용합니다. 팩스 발송은 추후 지원됩니다.
                </p>
                <ul className="claim-case-reclaim-modal__resend-list">
                  {generatedRequests.map((req) => (
                    <li key={req.id}>
                      <span>{req.companyName}</span>
                      <FormButton
                        htmlType="button"
                        variant="secondary"
                        size="sm"
                        loading={busy}
                        onClick={() => void runResendSame(req.id)}
                      >
                        동일 서류 재사용
                      </FormButton>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
        <div className="claim-case-reclaim-modal__footer">
          <FormButton htmlType="button" variant="secondary" onClick={onClose}>
            닫기
          </FormButton>
        </div>
      </div>
    </BaseDialog>
  )
}