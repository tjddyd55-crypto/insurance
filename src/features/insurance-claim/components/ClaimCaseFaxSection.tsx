import { useCallback, useEffect, useState } from 'react'
import { FormButton, FormInput } from '../../../components/form'
import {
  getClaimCaseRequestFax,
  patchClaimCaseRequestFax,
  type ClaimFaxPrepResponse,
} from '../api/claimCasesApi'
import { formatClaimFaxDisplay, showAdminFaxBlock, telHrefForPhone } from '../utils/claimCaseFaxUi'

type Props = {
  token: string
  caseId: number
  requestId: number
  companyName: string | null
  generated: boolean
}

export default function ClaimCaseFaxSection({ token, caseId, requestId, companyName, generated }: Props) {
  const [loading, setLoading] = useState(true)
  const [faxPrep, setFaxPrep] = useState<ClaimFaxPrepResponse | null>(null)
  const [manualMode, setManualMode] = useState(false)
  const [manualFax, setManualFax] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setMessage('')
    try {
      const data = await getClaimCaseRequestFax(token, caseId, requestId)
      setFaxPrep(data)
      if (data.faxNumber && data.source === 'manual') {
        setManualMode(true)
        setManualFax(formatClaimFaxDisplay(data.faxNumber))
        setConfirmed(Boolean(data.confirmedAt))
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '팩스 정보를 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token, caseId, requestId])

  useEffect(() => {
    void load()
  }, [load])

  const saveManual = async () => {
    const digits = manualFax.replace(/\D/g, '')
    if (digits.length < 8) {
      setMessage('팩스번호를 올바르게 입력해 주세요.')
      return
    }
    if (!confirmed) {
      setMessage('팩스번호를 안내받았는지 확인해 주세요.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      await patchClaimCaseRequestFax(token, caseId, requestId, { faxNumber: digits, confirmed: true })
      await load()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '팩스번호 저장에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }

  if (!generated) return null

  const adminFax = faxPrep?.adminFaxNumber?.trim() ?? ''
  const showAdmin = showAdminFaxBlock(adminFax, manualMode)

  return (
    <div className="claim-case-fax" aria-label={`${companyName ?? '보험회사'} 팩스 준비`}>
      <h4 className="claim-case-fax__title">팩스 발송 준비</h4>
      {loading ? <p className="claim-case-fax__hint">팩스 정보 불러오는 중…</p> : null}
      {message ? <p className="claim-case-step__error">{message}</p> : null}

      {showAdmin ? (
        <div className="claim-case-fax__admin">
          <p className="claim-case-fax__label">등록된 팩스번호</p>
          <p className="claim-case-fax__number">{formatClaimFaxDisplay(adminFax)}</p>
          <FormButton htmlType="button" variant="secondary" size="sm" onClick={() => setManualMode(true)}>
            다른 번호 직접 입력
          </FormButton>
        </div>
      ) : null}

      {!showAdmin && faxPrep ? (
        <div className="claim-case-fax__manual">
          {faxPrep.guidance ? <p className="claim-case-fax__guidance">{faxPrep.guidance}</p> : null}
          {faxPrep.contactPhones.length > 0 ? (
            <ul className="claim-case-fax__phones">
              {faxPrep.contactPhones.map((item) => (
                <li key={`${item.label}-${item.phone}`}>
                  <a className="claim-case-fax__tel" href={telHrefForPhone(item.phone)}>
                    {item.label}: {item.phone}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <label className="claim-case-fax__field">
            <span>안내받은 팩스번호</span>
            <FormInput
              value={manualFax}
              onChange={(event) => setManualFax(formatClaimFaxDisplay(event.target.value))}
              inputMode="tel"
              autoComplete="off"
            />
          </label>
          <label className="claim-case-fax__confirm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            팩스번호를 안내받았습니다.
          </label>
          <p className="claim-case-fax__note">직접 입력 번호는 현재 청구 건에만 저장됩니다.</p>
          <FormButton htmlType="button" variant="secondary" size="sm" loading={saving} onClick={() => void saveManual()}>
            팩스번호 저장
          </FormButton>
        </div>
      ) : null}

      <div className="claim-case-fax__send-row">
        <FormButton htmlType="button" variant="secondary" disabled title="추후 지원 예정">
          팩스 발송 (추후 지원)
        </FormButton>
      </div>
    </div>
  )
}