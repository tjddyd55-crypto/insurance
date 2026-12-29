import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useIsMobile from '../../../hooks/useIsMobile'
import { FormButton } from '../../../components/form'
import { BaseDialog } from '../../../components/dialog/BaseDialog'
import '../claim-case-reclaim-modal.css'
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
  variant?: 'pc' | 'mobile'
}

function companyList(row: ClaimCaseRecord | null): string {
  const reqs = row?.requests ?? row?.requestSummaries ?? []
  return reqs.map((r) => r.companyName).filter(Boolean).join(', ') || '—'
}

export default function ClaimCaseReclaimModal({
  open,
  onClose,
  token,
  source,
  isLegacy,
  variant,
}: Props) {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const resolvedVariant = variant ?? (isMobile ? 'mobile' : 'pc')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  const pageModifier = `insurance-claim-page--${resolvedVariant}`

  const attachmentCount = source?.attachmentsCount ?? source?.attachments?.length ?? 0
  const generatedRequests =
    !isLegacy &&
    (source?.requests?.filter(
      (r) => r.generated || r.status === 'generated' || r.status === 'downloaded',
    ) ??
      [])

  const runReclaim = async () => {
    if (!source || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const result = isLegacy
        ? await reclaimLegacyRequestAsCase(token, source.id)
        : await reclaimClaimCase(token, source.id)
      onClose()
      navigate(`/insurance-claim/cases/${result.case.id}`, {
        state: { previousCompanyIds: result.previousCompanyIds },
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '재청구 생성에 실패했습니다.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const runResendSame = async (requestId: number) => {
    if (!source || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const result = await postClaimCaseResendSame(token, source.id, requestId)
      onClose()
      navigate(`/insurance-claim/cases/${result.case.id}/detail`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '동일 서류 재사용에 실패했습니다.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <BaseDialog open={open} onClose={onClose} panelPreset="largeForm" closeOnBackdrop={false} ariaLabel="재청구">
      <div
        className={`insurance-claim-page ${pageModifier} claim-case-reclaim-modal claim-case-reclaim-modal--${resolvedVariant}`}
      >
        <h3 className="claim-case-reclaim-modal__title">재청구</h3>
        {source ? (
          <>
            <div className="claim-case-reclaim-modal__intro">
              <p className="claim-case-reclaim-modal__origin">
                <strong>원본 청구</strong> {formatKstDateDisplay(source.createdAt)} · {companyList(source)} · 첨부{' '}
                {attachmentCount}개
              </p>
              <p className="claim-case-reclaim-modal__note">원본 청구는 그대로 두고, 새 청구 건을 추가로 만듭니다.</p>
            </div>
            {error ? <p className="claim-case-step__error">{error}</p> : null}
            <div className="claim-case-reclaim-modal__body">
              <div className="claim-case-reclaim-modal__sections">
                <section className="claim-case-reclaim-modal__section claim-case-reclaim-modal__section--primary">
                  <h4 className="claim-case-reclaim-modal__section-title">입력·첨부·서명 유지하고 새로 작성</h4>
                  <p className="claim-case-reclaim-modal__section-desc">
                    기존에 적어 둔 공통 정보·보험회사별 항목·첨부 파일·서명을 그대로 가져옵니다. 내용을 바꾸거나
                    보험회사를 추가·변경한 뒤 새 청구로 작성할 수 있습니다.
                  </p>
                  <FormButton
                    htmlType="button"
                    variant="primary"
                    loading={busy}
                    fullWidth={resolvedVariant === 'mobile'}
                    onClick={() => void runReclaim()}
                  >
                    새 청구로 이어 작성
                  </FormButton>
                </section>
                {generatedRequests && generatedRequests.length > 0 ? (
                  <section className="claim-case-reclaim-modal__section">
                    <h4 className="claim-case-reclaim-modal__section-title">이미 만든 PDF 그대로 재사용</h4>
                    <p className="claim-case-reclaim-modal__hint">
                      수정 없이 서명·생성이 끝난 PDF를 그대로 씁니다. 상세 화면에서 다운로드·재전송을 할 수 있습니다.
                    </p>
                    <ul className="claim-case-reclaim-modal__resend-list">
                      {generatedRequests.map((req) => (
                        <li key={req.id} className="claim-case-reclaim-modal__resend-row">
                          <span>{req.companyName}</span>
                          <FormButton
                            htmlType="button"
                            variant="secondary"
                            size="sm"
                            loading={busy}
                            fullWidth={resolvedVariant === 'mobile'}
                            onClick={() => void runResendSame(req.id)}
                          >
                            동일 PDF 재사용
                          </FormButton>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
        <div className="claim-case-reclaim-modal__footer">
          <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={onClose}>
            닫기
          </FormButton>
        </div>
      </div>
    </BaseDialog>
  )
}