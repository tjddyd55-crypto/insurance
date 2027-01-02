import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FormButton, FormInput } from '../../../components/form'
import { SignaturePad, type SignaturePadHandle } from '../../consent/components/SignaturePad'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../components/ClaimDocumentViewer'
import {
  buildPublicClaimSignDocumentUrl,
  getPublicClaimSignSummary,
  mapPublicSignHttpError,
  submitPublicClaimSign,
  verifyPublicClaimSign,
  type ClaimPublicSignSummary,
} from '../api/claimPublicSignApi'
import '../insurance-claim-form.css'

type Step = 'loading' | 'blocked' | 'verify' | 'documents' | 'sign' | 'done'

export default function ClaimPublicSignPage() {
  const { token: linkToken = '' } = useParams()
  const signatureRef = useRef<SignaturePadHandle | null>(null)

  const [step, setStep] = useState<Step>('loading')
  const [summary, setSummary] = useState<ClaimPublicSignSummary | null>(null)
  const [blockedMessage, setBlockedMessage] = useState('')
  const [birth6, setBirth6] = useState('')
  const [session, setSession] = useState('')
  const [docList, setDocList] = useState<Array<{ requestId: number; kinds: string[]; companyName?: string }>>([])
  const [agreeAll, setAgreeAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerSources, setViewerSources] = useState<ClaimDocumentViewerSource[]>([])

  const loadSummary = useCallback(async () => {
    if (!linkToken.trim()) {
      setBlockedMessage('유효하지 않은 링크입니다.')
      setStep('blocked')
      return
    }
    setStep('loading')
    setError('')
    try {
      const data = await getPublicClaimSignSummary(linkToken)
      if (data.status === 'completed') {
        setBlockedMessage('이미 서명이 완료된 링크입니다.')
        setStep('blocked')
        return
      }
      setSummary(data)
      setStep('verify')
    } catch (e) {
      setBlockedMessage(mapPublicSignHttpError(e))
      setStep('blocked')
    }
  }, [linkToken])

  useEffect(() => {
    setSummary(null)
    setBirth6('')
    setSession('')
    setDocList([])
    setAgreeAll(false)
    void loadSummary()
  }, [loadSummary])

  const runVerify = async () => {
    const digits = birth6.replace(/\D/g, '').slice(0, 6)
    if (digits.length !== 6) {
      setError('생년월일 6자리를 입력해 주세요.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await verifyPublicClaimSign(linkToken, digits)
      setSession(result.session)
      setDocList(result.documents ?? [])
      setStep('documents')
    } catch (e) {
      const msg = mapPublicSignHttpError(e)
      if (msg.includes('시도 횟수')) {
        setBlockedMessage(msg)
        setStep('blocked')
        return
      }
      setError(msg)
    } finally {
      setBusy(false)
    }
  }

  const openDoc = (requestId: number, kind: string, title: string) => {
    if (!session) return
    setViewerSources([
      {
        kind: 'pdf',
        title,
        fetchBlob: async () => {
          const response = await fetch(buildPublicClaimSignDocumentUrl(linkToken, requestId, kind, session))
          if (!response.ok) throw new Error('문서를 불러오지 못했습니다.')
          return response.blob()
        },
      },
    ])
    setViewerOpen(true)
  }

  const submitSign = async () => {
    if (!agreeAll) {
      setError('청구서 및 개인정보 동의 내용을 확인해 주세요.')
      return
    }
    const pad = signatureRef.current
    if (!pad || pad.isEmpty()) {
      setError('서명을 입력해 주세요.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const blob = await pad.exportPng()
      const buffer = await blob.arrayBuffer()
      const bytes = new Uint8Array(buffer)
      let binary = ''
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i] ?? 0)
      const pngBase64 = btoa(binary)
      await submitPublicClaimSign(linkToken, { session, agreeAll: true, pngBase64 })
      setStep('done')
    } catch (e) {
      setError(mapPublicSignHttpError(e))
    } finally {
      setBusy(false)
    }
  }

  const expiresLabel = summary?.expiresAt ? new Date(summary.expiresAt).toLocaleString('ko-KR') : ''

  return (
    <main className="page claim-public-sign-page claim-public-sign-page--mobile">
      <header className="claim-public-sign-page__header">
        <h1>보험금 청구 서명</h1>
      </header>

      {step === 'loading' ? <p>불러오는 중…</p> : null}
      {step === 'blocked' ? <p className="claim-public-sign-page__blocked">{blockedMessage}</p> : null}

      {step === 'verify' && summary ? (
        <section className="claim-public-sign-page__section">
          <p>
            서명자 <strong>{summary.maskedSignerName}</strong> ({summary.signerRoleLabel})
          </p>
          <p>보험회사: {summary.companies.join(', ')}</p>
          <p>링크 만료: {expiresLabel}</p>
          <label className="claim-public-sign-page__field">
            <span>생년월일 6자리</span>
            <FormInput
              inputMode="numeric"
              maxLength={6}
              value={birth6}
              onChange={(event) => setBirth6(event.target.value.replace(/\D/g, '').slice(0, 6))}
              autoComplete="off"
            />
          </label>
          {error ? <p className="claim-case-step__error">{error}</p> : null}
          <FormButton htmlType="button" variant="primary" fullWidth loading={busy} onClick={() => void runVerify()}>
            본인 확인
          </FormButton>
        </section>
      ) : null}

      {step === 'documents' ? (
        <section className="claim-public-sign-page__section">
          <h2>서류 확인</h2>
          <ul className="claim-public-sign-page__doc-list">
            {docList.flatMap((item) =>
              (item.kinds ?? []).map((kind) => (
                <li key={`${item.requestId}-${kind}`}>
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    fullWidth
                    onClick={() =>
                      openDoc(
                        item.requestId,
                        kind,
                        `${item.companyName ? `${item.companyName} ` : ''}${kind === 'claim' ? '청구서' : '개인정보 동의서'}`,
                      )
                    }
                  >
                    {item.companyName && docList.length > 1 ? `${item.companyName} ` : ''}
                    {kind === 'claim' ? '청구서' : '개인정보 동의서'} 보기
                  </FormButton>
                </li>
              )),
            )}
          </ul>
          <label className="claim-public-sign-page__confirm">
            <input type="checkbox" checked={agreeAll} onChange={(e) => setAgreeAll(e.target.checked)} />
            청구서 및 개인정보 동의 내용을 확인했습니다
          </label>
          <FormButton htmlType="button" variant="primary" fullWidth disabled={!agreeAll} onClick={() => setStep('sign')}>
            서명하기
          </FormButton>
        </section>
      ) : null}

      {step === 'sign' ? (
        <section className="claim-public-sign-page__section">
          <h2>서명</h2>
          {summary?.unifiedGuardianConsent ? (
            <p className="claim-case-step__hint">
              계약자 및 미성년 피보험자의 법정대리인으로서 두 역할의 서명을 한 번의 서명으로 진행하는 데
              동의합니다.
            </p>
          ) : null}
          <SignaturePad ref={signatureRef} className="claim-public-sign-page__pad" />
          {error ? <p className="claim-case-step__error">{error}</p> : null}
          <FormButton htmlType="button" variant="primary" fullWidth loading={busy} onClick={() => void submitSign()}>
            서명 제출
          </FormButton>
        </section>
      ) : null}

      {step === 'done' ? (
        <section className="claim-public-sign-page__section">
          <h2>완료</h2>
          <p>서명이 정상적으로 제출되었습니다. 창을 닫아 주세요.</p>
        </section>
      ) : null}

      <ClaimDocumentViewer open={viewerOpen} onClose={() => setViewerOpen(false)} sources={viewerSources} />
    </main>
  )
}