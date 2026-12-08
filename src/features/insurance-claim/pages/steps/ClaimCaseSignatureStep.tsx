import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BaseDialog } from '../../../../components/dialog'
import { FormButton } from '../../../../components/form'
import { SignaturePad, type SignaturePadHandle } from '../../../consent/components/SignaturePad'
import {
  buildClaimCaseUnsignedPreviewFetcher,
  createClaimCaseSignLink,
  getClaimCaseSignatureStatus,
  postClaimCaseInPersonSignature,
  type ClaimCaseRecord,
  type ClaimSignatureSignerStatus,
  type ClaimSignatureStatusItem,
} from '../../api/claimCasesApi'
import ClaimDocumentViewer, {
  type ClaimDocumentViewerSource,
} from '../../components/ClaimDocumentViewer'
type Props = {
  token: string
  caseId: number
  caseRecord: ClaimCaseRecord
  onBack?: () => void
  onNext?: () => void
  variant?: 'wizard' | 'embedded'
}

type SignMethod = 'in_person' | 'remote'

type ActiveSigner = {
  requestId: number
  companyName: string
  signer: ClaimSignatureSignerStatus
}

const STALE_REASON = '보험회사 또는 주요 청구내용이 변경되어 다시 서명이 필요합니다.'

function companyNameForRequest(caseRecord: ClaimCaseRecord, requestId: number): string {
  const req = caseRecord.requests?.find((r) => r.id === requestId)
  return req?.companyName?.trim() || `요청 #${requestId}`
}

function allSignersComplete(status: ClaimSignatureStatusItem[]): boolean {
  for (const row of status) {
    for (const s of row.requiredSigners) {
      if (s.state !== 'signed') return false
    }
  }
  return status.length > 0
}

export default function ClaimCaseSignatureStep({
  token,
  caseId,
  caseRecord,
  onBack,
  onNext,
  variant = 'wizard',
}: Props) {
  const isEmbedded = variant === 'embedded'
  const [method, setMethod] = useState<SignMethod>('in_person')
  const [statusRows, setStatusRows] = useState<ClaimSignatureStatusItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState<ActiveSigner | null>(null)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerSources, setViewerSources] = useState<ClaimDocumentViewerSource[]>([])
  const [applyOther, setApplyOther] = useState<Record<number, boolean>>({})
  const [linkByRole, setLinkByRole] = useState<Record<string, string>>({})
  const [linkBusyRole, setLinkBusyRole] = useState<string | null>(null)
  const padRef = useRef<SignaturePadHandle | null>(null)
  /** 보험사 선택이 바뀌면(요청 추가/삭제) 서명 대상 목록을 다시 불러온다. */
  const requestKey = useMemo(
    () =>
      (caseRecord?.requests ?? [])
        .map((r) => r.id)
        .sort((a, b) => a - b)
        .join(','),
    [caseRecord?.requests],
  )
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const refreshStatus = useCallback(async () => {
    if (!token) return
    const res = await getClaimCaseSignatureStatus(token, caseId)
    setStatusRows(res.requests)
  }, [token, caseId])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setStatusRows([])
    setLinkByRole({})
    void refreshStatus()
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : '서명 상태를 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [caseId, refreshStatus, requestKey])

  useEffect(() => {
    const shouldPoll = method === 'remote' && Object.keys(linkByRole).length > 0
    if (!shouldPoll) {
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = null
      return
    }
    pollRef.current = setInterval(() => {
      void refreshStatus().catch(() => {})
    }, 5000)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [method, linkByRole, refreshStatus])

  const uniqueRoles = useMemo(() => {
    const map = new Map<string, { role: string; label: string; pending: boolean }>()
    for (const row of statusRows) {
      for (const s of row.requiredSigners) {
        const cur = map.get(s.role)
        const pending = s.state !== 'signed'
        if (!cur) {
          map.set(s.role, { role: s.role, label: s.label, pending })
        } else if (pending) {
          map.set(s.role, { ...cur, pending: true })
        }
      }
    }
    return [...map.values()]
  }, [statusRows])

  const canNext = allSignersComplete(statusRows)

  const openSignModal = (item: ActiveSigner) => {
    setActive(item)
    setApplyOther({})
  }

  const openUnsignedDocumentPreview = useCallback(
    (requestId: number) => {
      const companyName = companyNameForRequest(caseRecord, requestId)
      const sources: ClaimDocumentViewerSource[] = [
        {
          kind: 'pdf',
          title: `${companyName} 청구서`,
          fetchBlob: buildClaimCaseUnsignedPreviewFetcher(token, caseId, requestId, 'claim'),
        },
        {
          kind: 'pdf',
          title: `${companyName} 개인정보 동의서`,
          fetchBlob: buildClaimCaseUnsignedPreviewFetcher(token, caseId, requestId, 'consent'),
        },
      ]
      setViewerSources(sources)
      setViewerOpen(true)
    },
    [token, caseId, caseRecord],
  )

  const otherRequestsForApply = useMemo(() => {
    if (!active) return []
    return statusRows
      .filter((r) => r.requestId !== active.requestId)
      .map((r) => ({
        requestId: r.requestId,
        companyName: companyNameForRequest(caseRecord, r.requestId),
        needsSameRole: r.requiredSigners.some(
          (s) => s.role === active.signer.role && s.state !== 'signed',
        ),
      }))
      .filter((r) => r.needsSameRole)
  }, [active, statusRows, caseRecord])

  const finishInPersonSign = async () => {
    if (!active || !token) return
    const pad = padRef.current
    if (!pad || pad.isEmpty()) {
      setError('서명을 입력해 주세요.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const png = await pad.exportPng()
      const applyIds = otherRequestsForApply.filter((r) => applyOther[r.requestId]).map((r) => r.requestId)
      await postClaimCaseInPersonSignature(token, caseId, active.requestId, active.signer.role, png, {
        signerName: active.signer.personName,
        applyToRequestIds:
          applyIds.length > 0 ? [active.requestId, ...applyIds.filter((id) => id !== active.requestId)] : undefined,
      })
      setActive(null)
      await refreshStatus()
    } catch (e) {
      setError(e instanceof Error ? e.message : '서명 저장 실패')
    } finally {
      setBusy(false)
    }
  }

  const createRemoteLink = async (role: string) => {
    setLinkBusyRole(role)
    setError('')
    try {
      const { url } = await createClaimCaseSignLink(token, caseId, { role })
      setLinkByRole((prev) => ({ ...prev, [role]: url }))
    } catch (e) {
      setError(e instanceof Error ? e.message : '링크 생성 실패')
    } finally {
      setLinkBusyRole(null)
    }
  }

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      setError('클립보드 복사에 실패했습니다.')
    }
  }

  const shareLink = async (url: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: '보험금 청구 서명', url })
      } catch {
        // 사용자 취소
      }
    } else {
      await copyLink(url)
    }
  }

  return (
    <section
      className={`claim-case-step claim-case-step--signature${isEmbedded ? ' claim-case-step--embedded' : ''}`}
      id="claim-section-signature"
    >
      {!isEmbedded ? (
        <header className="claim-case-step__header">
          <h2>서명·동의</h2>
          <p>보험회사별 필요한 서명자 확인</p>
        </header>
      ) : null}

      <div className="claim-signature-method" role="group" aria-label="서명 방식">
        <FormButton
          htmlType="button"
          variant={method === 'in_person' ? 'primary' : 'secondary'}
          onClick={() => setMethod('in_person')}
        >
          대면 서명
        </FormButton>
        <FormButton
          htmlType="button"
          variant={method === 'remote' ? 'primary' : 'secondary'}
          onClick={() => setMethod('remote')}
        >
          비대면 서명
        </FormButton>
      </div>

      {loading ? <p>불러오는 중…</p> : null}
      {error ? <p className="claim-case-step__error">{error}</p> : null}

      <div className="claim-signature-status-list">
        {statusRows.map((row) => (
          <article key={row.requestId} className="claim-signature-insurer">
            <div className="claim-signature-insurer__head">
              <h3 className="claim-signature-insurer__title">
                {companyNameForRequest(caseRecord, row.requestId)}
              </h3>
              <FormButton
                htmlType="button"
                variant="secondary"
                size="sm"
                onClick={() => openUnsignedDocumentPreview(row.requestId)}
              >
                청구서·동의서 확인
              </FormButton>
            </div>
            <ul className="claim-signature-signers">
              {row.requiredSigners.map((signer) => (
                <li key={`${row.requestId}-${signer.role}`} className="claim-signature-signer">
                  <div>
                    <strong>{signer.label}</strong>
                    <span className="claim-signature-signer__name">{signer.personName || '—'}</span>
                  </div>
                  <span
                    className={`claim-signature-signer__state claim-signature-signer__state--${signer.state}`}
                  >
                    {signer.state === 'signed'
                      ? '서명 완료'
                      : signer.state === 'stale'
                        ? '다시 서명 필요'
                        : '미서명'}
                  </span>
                  {signer.state === 'stale' ? (
                    <p className="claim-case-step__hint">{STALE_REASON}</p>
                  ) : null}
                  {method === 'in_person' && (signer.state === 'missing' || signer.state === 'stale') ? (
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      onClick={() =>
                        openSignModal({
                          requestId: row.requestId,
                          companyName: companyNameForRequest(caseRecord, row.requestId),
                          signer,
                        })
                      }
                    >
                      서명하기
                    </FormButton>
                  ) : null}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      {method === 'remote' ? (
        <section className="claim-signature-remote" aria-label="비대면 서명 링크">
          <p className="claim-case-step__hint">
            고객에게 링크를 전달해 주세요. 고객이 생년월일로 본인 확인 후 서명합니다.
          </p>
          {uniqueRoles.map(({ role, label, pending }) =>
            pending ? (
              <div key={role} className="claim-signature-remote__role">
                <strong>{label}</strong>
                <FormButton
                  htmlType="button"
                  variant="primary"
                  disabled={linkBusyRole === role}
                  onClick={() => void createRemoteLink(role)}
                >
                  비대면 서명 링크 만들기
                </FormButton>
                {linkByRole[role] ? (
                  <div className="claim-signature-remote__url">
                    <input type="text" readOnly value={linkByRole[role]} aria-label="서명 링크" />
                    <FormButton htmlType="button" variant="secondary" onClick={() => void copyLink(linkByRole[role])}>
                      링크 복사
                    </FormButton>
                    <FormButton htmlType="button" variant="secondary" onClick={() => void shareLink(linkByRole[role])}>
                      공유
                    </FormButton>
                  </div>
                ) : null}
              </div>
            ) : null,
          )}
        </section>
      ) : null}

      {!isEmbedded && onBack && onNext ? (
        <footer className="claim-case-step__footer">
          <FormButton htmlType="button" variant="secondary" onClick={onBack}>
            이전
          </FormButton>
          <FormButton htmlType="button" variant="primary" onClick={onNext} disabled={!canNext}>
            다음
          </FormButton>
        </footer>
      ) : null}

      <BaseDialog
        open={active != null}
        onClose={() => !busy && setActive(null)}
        ariaLabel="대면 서명"
        closeOnBackdrop={false}
        closeOnEsc={!viewerOpen}
        panelPreset="default"
        panelClassName="claim-signature-modal-panel"
      >
        {active ? (
          <div className="claim-signature-modal">
            <div className="claim-signature-modal__head">
              <h3 className="claim-signature-modal__title">
                {active.companyName} · {active.signer.label}
              </h3>
              <FormButton
                htmlType="button"
                variant="secondary"
                size="sm"
                onClick={() => openUnsignedDocumentPreview(active.requestId)}
              >
                청구서·동의서 확인
              </FormButton>
            </div>
            <SignaturePad ref={padRef} className="claim-signature-modal__pad" />
            <div className="claim-signature-modal__pad-actions">
              <FormButton htmlType="button" variant="secondary" onClick={() => padRef.current?.clear()}>
                재작성
              </FormButton>
            </div>
            {otherRequestsForApply.length > 0 ? (
              <fieldset className="claim-signature-modal__apply">
                <legend>같은 서명을 다른 보험회사 문서에도 사용</legend>
                {otherRequestsForApply.map((r) => (
                  <label key={r.requestId} className="claim-signature-modal__apply-option">
                    <input
                      type="checkbox"
                      checked={Boolean(applyOther[r.requestId])}
                      onChange={(e) =>
                        setApplyOther((prev) => ({ ...prev, [r.requestId]: e.target.checked }))
                      }
                    />
                    <span>{r.companyName}</span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            <footer className="claim-signature-modal__footer">
              <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => setActive(null)}>
                취소
              </FormButton>
              <FormButton htmlType="button" variant="primary" disabled={busy} onClick={() => void finishInPersonSign()}>
                서명 완료
              </FormButton>
            </footer>
          </div>
        ) : null}
      </BaseDialog>

      <ClaimDocumentViewer open={viewerOpen} onClose={() => setViewerOpen(false)} sources={viewerSources} />
    </section>
  )
}