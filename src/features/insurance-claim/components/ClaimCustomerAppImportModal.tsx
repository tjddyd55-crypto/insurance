import { useEffect, useState } from 'react'
import { BaseDialog } from '../../../components/dialog'
import { FormButton } from '../../../components/form'
import {
  listCustomerClaimAppRequests,
  type CustomerClaimAppRequestGroup,
} from '../api/claimCasesApi'
import { formatKstDateDisplay } from '../../../utils/displayDateTime'

import '../claim-customer-import.css'

type Props = {
  open: boolean
  token: string
  customerId: number
  busy: boolean
  onClose: () => void
  onImport: (requestId: number) => void
}

export default function ClaimCustomerAppImportModal({
  open,
  token,
  customerId,
  busy,
  onClose,
  onImport,
}: Props) {
  const [rows, setRows] = useState<CustomerClaimAppRequestGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !token) return
    let cancelled = false
    setLoading(true)
    setError('')
    void listCustomerClaimAppRequests(token, customerId)
      .then((res) => {
        if (!cancelled) setRows(res.requests)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : '불러오기 실패')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, token, customerId])

  return (
    <BaseDialog open={open} onClose={onClose} ariaLabel="고객 청구 불러오기" panelClassName="claim-import-panel" closeOnBackdrop={false}>
      <div className="claim-app-import-modal">
        <div className="claim-import-heading">
          <h2 className="claim-app-import-modal__title">고객 청구 불러오기</h2>
          <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={onClose}>닫기</FormButton>
        </div>
        {loading ? <p>불러오는 중…</p> : null}
        {error ? <p className="claim-case-step__error">{error}</p> : null}
        {!loading && rows.length === 0 ? <p>고객앱 접수 내역이 없습니다.</p> : null}
        <ul className="claim-app-import-modal__list" aria-label="고객 청구 목록">
          {rows.map((row) => (
            <li key={row.id} className="claim-app-import-modal__item">
              <div>
                <strong>{row.title || '청구 접수'}</strong>
                <span className="claim-app-import-modal__meta">
                  접수일 {formatKstDateDisplay(row.submittedAt)} · 파일 {row.files.length}개
                </span>
              </div>
              <FormButton
                htmlType="button"
                variant="primary"
                disabled={busy}
                onClick={() => onImport(row.id)}
              >
                불러오기 및 보험회사 선택
              </FormButton>
            </li>
          ))}
        </ul>
      </div>
    </BaseDialog>
  )
}