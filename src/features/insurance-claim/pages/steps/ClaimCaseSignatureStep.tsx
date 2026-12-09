import { useCallback, useEffect, useRef, useState } from 'react'
import { FormButton } from '../../../../components/form'
import { SignaturePad, type SignaturePadHandle } from '../../../consent/components/SignaturePad'
import {
  buildClaimCaseUnsignedPreviewFetcher,
  createClaimCaseSignLink,
  getClaimCaseSignatureStatus,
  postClaimCaseInPersonSignature,
  type ClaimCaseCommonData,
  type ClaimCaseRecord,
  type ClaimSignatureStatusItem,
} from '../../api/claimCasesApi'
import ClaimDocumentViewer, { type ClaimDocumentViewerSource } from '../../components/ClaimDocumentViewer'

type ConsentTarget = { id: number; company: string; revision: string; state: string }

type Person = {
  key: string
  role: string
  name: string
  label: string
  targets: ConsentTarget[]
}

function PersonSignatureCard({ person, onReview, onSave, disabled }: {
  person: Person
  onReview: (target: ConsentTarget) => void
  onSave: (png: Blob, targets: ConsentTarget[]) => Promise<void>
  disabled: boolean
}) {
  const pad = useRef<SignaturePadHandle>(null)
  const [agreed, setAgreed] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [rewrite, setRewrite] = useState(false)
  const signed = person.targets.length > 0 && person.targets.every(target => target.state === 'signed')
  const targets = person.targets.filter(target => rewrite || target.state !== 'signed')
  const locked = disabled || busy || targets.length === 0
  const isReviewed = (target: ConsentTarget) => agreed.includes(`${target.id}:${target.revision}`)

  return (
    <article className="claim-signature-insurer claim-person-signature">
      <h3>{person.label} 서명</h3>
      <p>{person.name || '이름을 입력해 주세요.'} · {signed ? '서명 완료' : person.targets.some(target => target.state === 'stale') ? '문서 또는 정보가 변경되어 재서명 필요' : '서명 대기'}</p>
      <div aria-disabled={disabled || busy || (signed && !rewrite)}>
        <SignaturePad ref={pad} className="claim-signature-modal__pad" />
      </div>
      {targets.length ? (
        <fieldset className="claim-person-signature__documents" disabled={disabled || busy}>
          <legend>서명에 포함할 문서</legend>
          {targets.map(target => (
            <div key={target.id}>
              <button className="claim-person-signature__document-link" type="button" onClick={() => onReview(target)}>
                {target.company} 문서 보기
              </button>
              <label>
                <input type="checkbox" checked={isReviewed(target)} onChange={event => {
                  const key = `${target.id}:${target.revision}`
                  setAgreed(previous => event.target.checked ? [...previous, key] : previous.filter(item => item !== key))
                }} />
                이 청구서와 개인정보 동의서를 확인하고 서명에 동의합니다.
              </label>
            </div>
          ))}
        </fieldset>
      ) : null}
      {!person.targets.length ? <p>저장된 청구 정보와 서명할 문서가 준비되면 서명을 완료할 수 있습니다.</p> : null}
      {error ? <p role="alert" className="claim-case-step__error">{error}</p> : null}
      <div className="claim-signature-modal__pad-actions">
        <FormButton htmlType="button" variant="secondary" disabled={disabled || busy || !person.targets.length} onClick={() => {
          pad.current?.clear()
          setRewrite(signed)
          setAgreed([])
          setError('')
        }}>재작성</FormButton>
        <FormButton htmlType="button" variant="primary" disabled={locked || !targets.every(isReviewed)} onClick={async () => {
          if (!pad.current || pad.current.isEmpty()) { setError('서명을 입력해 주세요.'); return }
          setBusy(true)
          setError('')
          try {
            await onSave(await pad.current.exportPng(), targets)
            pad.current.clear()
            setAgreed([])
            setRewrite(false)
          } catch (error) {
            setError(error instanceof Error ? error.message : '서명을 저장하지 못했습니다.')
          } finally {
            setBusy(false)
          }
        }}>서명 완료</FormButton>
      </div>
    </article>
  )
}

export default function ClaimCaseSignatureStep({ token, caseId, caseRecord, commonData = caseRecord.commonData, disabled = false, variant = 'wizard', onBack, onNext }: {
  token: string
  caseId: number | null
  caseRecord: ClaimCaseRecord
  commonData?: ClaimCaseCommonData
  disabled?: boolean
  variant?: 'wizard' | 'embedded'
  onBack?: () => void
  onNext?: () => void
}) {
  const [method, setMethod] = useState<'in_person' | 'remote'>('in_person')
  const [rows, setRows] = useState<ClaimSignatureStatusItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [viewer, setViewer] = useState<ClaimDocumentViewerSource[]>([])
  const [links, setLinks] = useState<Record<string, string>>({})
  const [requesting, setRequesting] = useState(false)
  const requestKey = (caseRecord.requests ?? []).map(request => request.id).join(',')
  const refresh = useCallback(async () => {
    if (caseId == null) { setRows([]); return }
    const { requests } = await getClaimCaseSignatureStatus(token, caseId)
    setRows(requests)
  }, [caseId, token])

  useEffect(() => {
    let active = true
    setLoading(caseId != null)
    setLinks({})
    setError('')
    if (caseId == null) setRows([])
    else {
      void getClaimCaseSignatureStatus(token, caseId)
        .then(result => { if (active) setRows(result.requests) })
        .catch(error => { if (active) setError(error.message) })
        .finally(() => { if (active) setLoading(false) })
    }
    return () => { active = false }
  }, [token, caseId, requestKey, caseRecord.commonData])

  const hasLinks = Object.keys(links).length > 0
  useEffect(() => {
    if (method !== 'remote' || !hasLinks) return
    const timer = setInterval(() => void refresh().catch(() => {}), 5000)
    return () => clearInterval(timer)
  }, [method, hasLinks, refresh])

  const roles = [
    { role: 'insured', label: '피보험자', name: commonData.insured.name },
    ...(commonData.contractorMode === 'different' ? [{ role: 'contractor', label: '계약자', name: commonData.contractor.name }] : []),
    ...(commonData.beneficiaryMode === 'custom' ? [{ role: 'beneficiary', label: '수익자', name: commonData.beneficiary.name }] : []),
  ]
  const groups = new Map<string, Person>()
  for (const row of rows) {
    if (!row.documentsReady || !row.documentRevision || row.locked) continue
    for (const signer of row.requiredSigners) {
      if (!signer.personKey || !signer.personName || signer.missingSigner) continue
      if (['insured', 'contractor', 'beneficiary'].includes(signer.role) &&
        !roles.some(item => item.role === signer.role)) continue
      const person = groups.get(signer.personKey) ?? {
        key: signer.personKey, role: signer.role, label: signer.label, name: signer.personName, targets: [],
      }
      const company = caseRecord.requests?.find(request => request.id === row.requestId)?.companyName || '보험회사'
      person.targets.push({ id: row.requestId, company, revision: row.documentRevision, state: signer.state })
      groups.set(person.key, person)
    }
  }
  const ordered = [...roles.flatMap(role => {
    const key = role.role as 'insured' | 'contractor' | 'beneficiary'
    const person = commonData[key]
    const savedPerson = caseRecord.commonData[key]
    const samePerson = person.name === savedPerson.name && person.ssn === savedPerson.ssn && person.phone === savedPerson.phone
    const matches = samePerson ? [...groups.values()].filter(person => person.role === role.role) : []
    return matches.length ? matches : [{ ...role, key: JSON.stringify([role.role, person.name, person.ssn, person.phone]), targets: [] }]
  }), ...(!disabled ? [...groups.values()].filter(person => !['insured', 'contractor', 'beneficiary'].includes(person.role)) : [])]

  return (
    <section className="claim-case-step claim-case-step--signature" id="claim-section-signature">
      {variant === 'wizard' ? <h2>서명·동의</h2> : null}
      <div className="claim-signature-method" role="group" aria-label="서명 방식">
        <FormButton htmlType="button" variant={method === 'in_person' ? 'primary' : 'secondary'} onClick={() => setMethod('in_person')}>대면 서명</FormButton>
        <FormButton htmlType="button" variant={method === 'remote' ? 'primary' : 'secondary'} onClick={() => setMethod('remote')}>비대면 서명</FormButton>
      </div>
      {loading ? <p>서명 상태를 불러오는 중…</p> : null}
      {error ? <p role="alert" className="claim-case-step__error">{error}</p> : null}
      <div className="claim-signature-status-list">
        {ordered.map(person => method === 'in_person' ? (
          <PersonSignatureCard key={person.key} person={person} disabled={disabled || loading || caseId == null}
            onReview={target => {
              if (caseId == null) return
              setViewer([
                { title: `${target.company} 청구서`, kind: 'pdf', fetchBlob: buildClaimCaseUnsignedPreviewFetcher(token, caseId, target.id, 'claim') },
                { title: `${target.company} 개인정보 동의서`, kind: 'pdf', fetchBlob: buildClaimCaseUnsignedPreviewFetcher(token, caseId, target.id, 'consent') },
              ])
            }}
            onSave={async (png, targets) => {
              if (caseId == null) return
              try {
                for (const target of targets) {
                  await postClaimCaseInPersonSignature(token, caseId, target.id, person.role, png, {
                    documentRevision: target.revision, personKey: person.key,
                  })
                }
              } finally {
                await refresh()
              }
            }}
          />
        ) : (
          <div key={person.key} className="claim-signature-remote__role">
            <strong>{person.label} {person.name}</strong>
            {person.targets.length && person.targets.every(target => target.state === 'signed') ? <p>서명 완료</p> : (
              <FormButton htmlType="button" variant="secondary" disabled={disabled || requesting || !person.targets.length} onClick={async () => {
                if (caseId == null) return
                setRequesting(true)
                setError('')
                try {
                  const { url } = await createClaimCaseSignLink(token, caseId, {
                    role: person.role, requestIds: person.targets.filter(target => target.state !== 'signed').map(target => target.id),
                  })
                  setLinks(previous => ({ ...previous, [person.key]: url }))
                } catch (error) {
                  setError(error instanceof Error ? error.message : '링크를 만들지 못했습니다.')
                } finally { setRequesting(false) }
              }}>비대면 서명 링크 만들기</FormButton>
            )}
            {links[person.key] ? (
              <div className="claim-signature-remote__url">
                <input readOnly value={links[person.key]} aria-label="서명 링크" />
                <FormButton htmlType="button" variant="secondary" onClick={() =>
                  void navigator.clipboard.writeText(links[person.key]).catch(() => setError('링크를 복사하지 못했습니다.'))}>링크 복사</FormButton>
                {navigator.share ? <FormButton htmlType="button" variant="secondary" onClick={() =>
                  void navigator.share({ title: '보험금 청구 서명', url: links[person.key] }).catch(() => {})}>공유</FormButton> : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {variant === 'wizard' && onBack && onNext ? (
        <footer className="claim-case-step__footer">
          <FormButton htmlType="button" variant="secondary" onClick={onBack}>이전</FormButton>
          <FormButton htmlType="button" variant="primary" onClick={onNext} disabled={!rows.length || rows.some(row => row.requiredSigners.some(signer => signer.state !== 'signed'))}>다음</FormButton>
        </footer>
      ) : null}
      <ClaimDocumentViewer open={viewer.length > 0} onClose={() => setViewer([])} sources={viewer} />
    </section>
  )
}
