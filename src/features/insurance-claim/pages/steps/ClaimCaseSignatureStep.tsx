import { copyTextToClipboard } from '../../../../lib/clipboard'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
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

export type ClaimCaseSignatureHandle = {
  review: () => void
  save: () => Promise<void>
}

export default forwardRef<ClaimCaseSignatureHandle, {
  token: string
  caseId: number | null
  caseRecord: ClaimCaseRecord
  commonData?: ClaimCaseCommonData
  disabled?: boolean
  onPendingChange?: (pending: boolean) => void
}>(function ClaimCaseSignatureStep({
  token, caseId, caseRecord, commonData = caseRecord.commonData, disabled = false, onPendingChange,
}, ref) {
  const pads = useRef(new Map<string, SignaturePadHandle>())
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [rewrites, setRewrites] = useState<Record<string, boolean>>({})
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
    if (!hasLinks) return
    const timer = setInterval(() => void refresh().catch(() => {}), 5000)
    return () => clearInterval(timer)
  }, [hasLinks, refresh])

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

  const canvasKey = (person: Person) => JSON.stringify([person.key, person.targets.map(target => target.revision)])
  const pendingPeople = ordered.filter(person => pending[canvasKey(person)])
  const updatePending = (key: string, value: boolean) => setPending(previous => (
    Boolean(previous[key]) === value ? previous : { ...previous, [key]: value }
  ))
  useEffect(() => { onPendingChange?.(pendingPeople.length > 0) }, [onPendingChange, pendingPeople.length])

  useImperativeHandle(ref, () => ({
    review() {
      if (caseId == null) return
      const targets = new Map(pendingPeople.flatMap(person => person.targets
        .filter(target => rewrites[person.key] || target.state !== 'signed')
        .map(target => [target.id, target] as const)))
      setViewer([...targets.values()].flatMap(target => [
        { title: `${target.company} 청구서`, kind: 'pdf', fetchBlob: buildClaimCaseUnsignedPreviewFetcher(token, caseId, target.id, 'claim') },
        { title: `${target.company} 개인정보 동의서`, kind: 'pdf', fetchBlob: buildClaimCaseUnsignedPreviewFetcher(token, caseId, target.id, 'consent') },
      ]))
    },
    async save() {
      if (!pendingPeople.length || caseId == null) return
      const { requests } = await getClaimCaseSignatureStatus(token, caseId)
      const uploads = []
      for (const person of pendingPeople) {
        const pad = pads.current.get(canvasKey(person))
        if (!pad || pad.isEmpty()) continue
        const targets = person.targets.filter(target => rewrites[person.key] || target.state !== 'signed')
        for (const target of targets) {
          const latest = requests.find(row => row.requestId === target.id)
          if (latest?.locked || latest?.documentRevision !== target.revision ||
            !latest.requiredSigners.some(signer => signer.personKey === person.key && signer.role === person.role)) {
            throw new Error('서명 대상자 또는 문서가 변경되었습니다. 다시 확인해 주세요.')
          }
        }
        uploads.push({ person, pad, png: await pad.exportPng(), targets })
      }
      for (const { person, pad, png, targets } of uploads) {
        for (const target of targets) {
          await postClaimCaseInPersonSignature(token, caseId, target.id, person.role, png, {
            documentRevision: target.revision, personKey: person.key, consentConfirmed: true,
          })
        }
        pad.clear()
        updatePending(canvasKey(person), false)
      }
      setRewrites({})
      await refresh()
    },
  }))

  return (
    <section className="claim-case-step claim-case-step--signature" id="claim-section-signature">
      {error ? <p role="alert" className="claim-case-step__error">{error}</p> : null}
      {ordered.map(person => {
        const signed = person.targets.length > 0 && person.targets.every(target => target.state === 'signed')
        const locked = disabled || loading || !person.targets.length
        return (
          <article className="claim-person-signature" key={person.key}>
            <div className="claim-person-signature__heading">
              <strong>{person.label}, {person.name || '이름 미입력'}{signed && !rewrites[person.key] ? ' · 서명 완료' : ''}</strong>
              <FormButton htmlType="button" size="sm" variant="secondary" disabled={locked} onClick={() => {
                document.getElementById(`claim-pad-${person.key}`)?.focus()
              }}>대면서명</FormButton>
              <FormButton htmlType="button" size="sm" variant="secondary" disabled={locked || requesting || signed} onClick={async () => {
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
              }}>비대면서명</FormButton>
              <FormButton htmlType="button" size="sm" variant="secondary" disabled={locked} onClick={() => {
                pads.current.get(canvasKey(person))?.clear()
                updatePending(canvasKey(person), false)
                setRewrites(previous => ({ ...previous, [person.key]: true }))
              }}>재작성</FormButton>
            </div>
            {links[person.key] ? (
              <div className="claim-signature-remote__url">
                <input readOnly value={links[person.key]} aria-label="비대면 서명 링크" />
                <FormButton htmlType="button" size="sm" variant="secondary" onClick={() =>
                  void copyTextToClipboard(links[person.key])}>링크 복사</FormButton>
                {navigator.share ? <FormButton htmlType="button" size="sm" variant="secondary" onClick={() =>
                  void navigator.share({ title: '보험금 청구 서명', url: links[person.key] }).catch(() => {})}>공유</FormButton> : null}
              </div>
            ) : null}
            <div tabIndex={-1} id={`claim-pad-${person.key}`} aria-disabled={locked || (signed && !rewrites[person.key])}>
              <SignaturePad key={canvasKey(person)} ref={pad => { if (pad) pads.current.set(canvasKey(person), pad); else pads.current.delete(canvasKey(person)) }}
                className="claim-signature-modal__pad" onDirtyChange={value => updatePending(canvasKey(person), value)} />
            </div>
          </article>
        )
      })}
      <ClaimDocumentViewer open={viewer.length > 0} onClose={() => setViewer([])} sources={viewer} />
    </section>
  )
})
