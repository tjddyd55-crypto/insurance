import { copyTextToClipboard } from '../../../../lib/clipboard'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { FormButton, FormInput } from '../../../../components/form'
import { SignaturePad, type SignaturePadHandle } from '../../../consent/components/SignaturePad'
import {
  createClaimCaseSignLink,
  fetchClaimCaseSignatureImageBlob,
  getClaimCaseSignatureStatus,
  postClaimCaseInPersonSignature,
  type ClaimCaseCommonData,
  type ClaimCaseRecord,
  type ClaimSignatureStatusItem,
} from '../../api/claimCasesApi'
import { claimSignerPadKey } from '../../utils/claimSignaturePadKey'
import { isMinorInsuredFromPerson } from '../../utils/claimCaseHelpers'

type ConsentTarget = { id: number; company: string; revision: string; state: string }

type Person = {
  key: string
  role: string
  name: string
  label: string
  targets: ConsentTarget[]
}

export type ClaimCaseSignatureHandle = {
  save: (caseIdOverride?: number) => Promise<void>
}

function signaturePadKey(person: Person): string {
  return claimSignerPadKey(person.role, person.name)
}

function resolveSignerTargetsFromStatus(
  role: string,
  personName: string,
  requests: ClaimSignatureStatusItem[],
  caseRecord: ClaimCaseRecord,
): { personKey: string; targets: ConsentTarget[] } | null {
  const targets: ConsentTarget[] = []
  let personKey = ''
  const trimmedName = personName.trim()
  for (const row of requests) {
    if (!row.documentsReady || !row.documentRevision || row.locked) continue
    for (const signer of row.requiredSigners) {
      if (signer.role !== role || signer.missingSigner || !signer.personKey) continue
      if (trimmedName && signer.personName?.trim() && signer.personName.trim() !== trimmedName) continue
      personKey = signer.personKey
      const company =
        caseRecord.requests?.find((request) => request.id === row.requestId)?.companyName ?? '보험회사'
      targets.push({
        id: row.requestId,
        company,
        revision: row.documentRevision,
        state: signer.state,
      })
    }
  }
  if (!targets.length || !personKey) return null
  return { personKey, targets }
}

export default forwardRef<
  ClaimCaseSignatureHandle,
  {
    token: string
    caseId: number | null
    caseRecord: ClaimCaseRecord
    commonData?: ClaimCaseCommonData
    disabled?: boolean
    onPendingChange?: (pending: boolean) => void
    onEnsureCaseForRemoteSign?: () => Promise<number | null>
  }
>(function ClaimCaseSignatureStep(
  {
    token,
    caseId,
    caseRecord,
    commonData = caseRecord.commonData,
    disabled = false,
    onPendingChange,
    onEnsureCaseForRemoteSign,
  },
  ref,
) {
  const pads = useRef(new Map<string, SignaturePadHandle>())
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [rewrites, setRewrites] = useState<Record<string, boolean>>({})
  const [rows, setRows] = useState<ClaimSignatureStatusItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [links, setLinks] = useState<Record<string, string>>({})
  const [requesting, setRequesting] = useState(false)
  const [restoredUrls, setRestoredUrls] = useState<Record<string, string>>({})
  const requestKey = (caseRecord.requests ?? []).map((request) => request.id).join(',')
  const refresh = useCallback(async () => {
    if (caseId == null) {
      setRows([])
      return
    }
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
        .then((result) => {
          if (active) setRows(result.requests)
        })
        .catch((loadError) => {
          if (active) setError(loadError instanceof Error ? loadError.message : '서명 상태를 불러오지 못했습니다.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }
    return () => {
      active = false
    }
  }, [token, caseId, requestKey, caseRecord.commonData])

  const hasLinks = Object.keys(links).length > 0
  useEffect(() => {
    if (!hasLinks) return
    const timer = setInterval(() => void refresh().catch(() => {}), 5000)
    return () => clearInterval(timer)
  }, [hasLinks, refresh])

  useEffect(() => {
    return () => {
      for (const url of Object.values(restoredUrls)) {
        URL.revokeObjectURL(url)
      }
    }
  }, [restoredUrls])

  useEffect(() => {
    if (caseId == null || loading) {
      return
    }
    let cancelled = false
    const loadRestored = async () => {
      const nextUrls: Record<string, string> = {}
      const seen = new Set<string>()
      for (const row of rows) {
        if (!row.documentsReady || !row.documentRevision) continue
        for (const signer of row.requiredSigners) {
          if (signer.state !== 'signed' || !signer.personKey) continue
          const padKey = claimSignerPadKey(signer.role, signer.personName ?? '')
          if (rewrites[padKey] || seen.has(padKey)) continue
          seen.add(padKey)
          try {
            const blob = await fetchClaimCaseSignatureImageBlob(token, caseId, row.requestId, signer.role)
            if (cancelled) return
            nextUrls[padKey] = URL.createObjectURL(blob)
          } catch {
            // 개별 서명만 누락될 수 있음 — 나머지는 계속 로드
          }
        }
      }
      if (cancelled) {
        for (const url of Object.values(nextUrls)) URL.revokeObjectURL(url)
        return
      }
      setRestoredUrls((prev) => {
        for (const url of Object.values(prev)) URL.revokeObjectURL(url)
        return nextUrls
      })
    }
    void loadRestored()
    return () => {
      cancelled = true
    }
  }, [caseId, loading, rows, token, rewrites])

  const unifiedContractorGuardian = rows.some((row) =>
    row.requiredSigners.some((signer) => signer.unifiedWithRole === 'contractor'),
  )

  const minorGuardianGuidanceNeeded =
    isMinorInsuredFromPerson(commonData.insured) &&
    rows.some((row) =>
      row.requiredSigners.some(
        (signer) =>
          signer.missingSigner &&
          (signer.role === 'guardian' || signer.role === 'insured'),
      ),
    )

  const roles = [
    { role: 'insured', label: '피보험자', name: commonData.insured.name },
    ...(commonData.contractorMode === 'different'
      ? [
          {
            role: 'contractor',
            label: unifiedContractorGuardian ? '계약자·법정대리인' : '계약자',
            name: commonData.contractor.name,
          },
        ]
      : []),
    ...(commonData.beneficiaryMode === 'custom'
      ? [{ role: 'beneficiary', label: '수익자', name: commonData.beneficiary.name }]
      : []),
    ...(commonData.guardianMode === 'custom' && commonData.guardian?.name?.trim()
      ? [{ role: 'guardian', label: '법정대리인', name: commonData.guardian.name }]
      : []),
  ]
  const groups = new Map<string, Person>()
  for (const row of rows) {
    if (!row.documentsReady || !row.documentRevision) continue
    for (const signer of row.requiredSigners) {
      if (signer.unifiedWithRole === 'contractor' && signer.role === 'guardian') continue
      if (!signer.personKey || !signer.personName || signer.missingSigner) continue
      if (
        ['insured', 'contractor', 'beneficiary'].includes(signer.role) &&
        !roles.some((item) => item.role === signer.role)
      ) {
        continue
      }
      const person = groups.get(signer.personKey) ?? {
        key: signer.personKey,
        role: signer.role,
        label: signer.label,
        name: signer.personName,
        targets: [],
      }
      const company =
        caseRecord.requests?.find((request) => request.id === row.requestId)?.companyName ?? '보험회사'
      person.targets.push({
        id: row.requestId,
        company,
        revision: row.documentRevision,
        state: signer.state,
      })
      groups.set(person.key, person)
    }
  }
  const ordered = [
    ...roles.flatMap((role) => {
      const roleKey = role.role as 'insured' | 'contractor' | 'beneficiary'
      const person = commonData[roleKey]
      const savedPerson = caseRecord.commonData[roleKey]
      const samePerson =
        person.name === savedPerson.name &&
        person.ssn === savedPerson.ssn &&
        person.phone === savedPerson.phone
      const matches = samePerson ? [...groups.values()].filter((item) => item.role === role.role) : []
      return matches.length
        ? matches
        : [
            {
              ...role,
              key: JSON.stringify([role.role, person.name, person.ssn, person.phone]),
              targets: [],
            },
          ]
    }),
    ...[...groups.values()].filter(
      (person) => !['insured', 'contractor', 'beneficiary'].includes(person.role),
    ),
  ]

  const pendingPeople = ordered.filter((person) => pending[signaturePadKey(person)])
  const updatePending = (key: string, value: boolean) =>
    setPending((previous) => (Boolean(previous[key]) === value ? previous : { ...previous, [key]: value }))
  useEffect(() => {
    onPendingChange?.(pendingPeople.length > 0)
  }, [onPendingChange, pendingPeople.length])

  useImperativeHandle(ref, () => ({
    async save(caseIdOverride?: number) {
      const activeCaseId = caseIdOverride ?? caseId
      if (activeCaseId == null) {
        throw new Error('청구를 저장한 뒤 서명을 업로드할 수 있습니다.')
      }
      if (!pendingPeople.length) {
        return
      }
      const { requests } = await getClaimCaseSignatureStatus(token, activeCaseId)
      const uploads: Array<{
        pad: SignaturePadHandle
        padKey: string
        personKey: string
        role: string
        png: Blob
        targets: ConsentTarget[]
      }> = []

      for (const person of pendingPeople) {
        const padStableKey = signaturePadKey(person)
        const pad = pads.current.get(padStableKey)
        if (!pad) {
          throw new Error('서명 입력란을 찾지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.')
        }
        if (
          !pad.isEmpty() &&
          !pending[padStableKey] &&
          !restoredUrls[padStableKey] &&
          !rewrites[padStableKey]
        ) {
          throw new Error('서명이 반영되지 않았습니다. 서명란을 다시 터치한 뒤 저장해 주세요.')
        }
        if (pad.isEmpty()) continue
        if (!pending[padStableKey] && restoredUrls[padStableKey] && !rewrites[padStableKey]) {
          continue
        }

        let personKey = person.key
        let targets = person.targets.filter((target) => rewrites[padStableKey] || target.state !== 'signed')
        if (!targets.length) {
          const resolved = resolveSignerTargetsFromStatus(person.role, person.name, requests, caseRecord)
          if (!resolved) {
            throw new Error(
              '서명 문서를 준비하지 못했습니다. 보험회사 선택을 확인한 뒤 다시 시도해 주세요.',
            )
          }
          personKey = resolved.personKey
          targets = resolved.targets.filter((target) => rewrites[padStableKey] || target.state !== 'signed')
        }
        if (!targets.length) {
          throw new Error('서명을 업로드할 대상이 없습니다. 보험회사 선택을 확인해 주세요.')
        }

        for (const target of targets) {
          const latest = requests.find((row) => row.requestId === target.id)
          if (
            latest?.locked ||
            latest?.documentRevision !== target.revision ||
            !latest.requiredSigners.some(
              (signer) => signer.personKey === personKey && signer.role === person.role,
            )
          ) {
            throw new Error('서명 대상자 또는 문서가 변경되었습니다. 다시 확인해 주세요.')
          }
        }
        uploads.push({
          pad,
          padKey: padStableKey,
          personKey,
          role: person.role,
          png: await pad.exportPng(),
          targets,
        })
      }

      if (uploads.length === 0) {
        throw new Error('서명을 업로드할 내용이 없습니다. 서명란에 다시 서명해 주세요.')
      }

      for (const { pad, padKey, personKey, role, png, targets } of uploads) {
        const unifiedConsent = role === 'contractor' && unifiedContractorGuardian
        for (const target of targets) {
          await postClaimCaseInPersonSignature(token, activeCaseId, target.id, role, png, {
            documentRevision: target.revision,
            personKey,
            consentConfirmed: true,
            ...(unifiedConsent ? { unifiedGuardianConsent: true } : {}),
          })
        }
        updatePending(padKey, false)
        pad.markSaved()
      }
      setRewrites({})
      await refresh()
    },
  }))

  return (
    <section className="claim-case-step claim-case-step--signature" id="claim-section-signature">
      {error ? (
        <p role="alert" className="claim-case-step__error">
          {error}
        </p>
      ) : null}
      {minorGuardianGuidanceNeeded ? (
        <p className="claim-case-step__hint" role="status">
          미성년 피보험자의 법정대리인 확인이 필요합니다. 기본 정보에서 계약자를 법정대리인으로 확인하거나 별도
          입력해 주세요.
        </p>
      ) : null}
      {ordered.map((person) => {
        const signed = person.targets.length > 0 && person.targets.every((target) => target.state === 'signed')
        const interactionLocked = disabled || loading
        const padStableKey = signaturePadKey(person)
        const padBlocked = interactionLocked || (signed && !rewrites[padStableKey])
        const showUnifiedNote =
          person.role === 'contractor' && unifiedContractorGuardian && !signed
        return (
          <article className="claim-person-signature" key={padStableKey}>
            <div className="claim-person-signature__heading">
              <strong>
                {person.label} · {person.name || '이름 미입력'}
                {signed && !rewrites[padStableKey] ? ' · 서명 완료' : ''}
              </strong>
              {showUnifiedNote ? (
                <p className="claim-case-step__hint">
                  확인된 동일인 서명으로 계약자·법정대리인 서명이 함께 적용됩니다.
                </p>
              ) : null}
              <FormButton
                htmlType="button"
                size="sm"
                variant="secondary"
                disabled={interactionLocked}
                onClick={() => {
                  document.getElementById(`claim-pad-${padStableKey}`)?.focus()
                }}
              >
                대면서명
              </FormButton>
              <FormButton
                htmlType="button"
                size="sm"
                variant="secondary"
                disabled={interactionLocked || requesting || (signed && !rewrites[padStableKey])}
                onClick={async () => {
                  setRequesting(true)
                  setError('')
                  try {
                    let activeCaseId = caseId
                    if (activeCaseId == null && onEnsureCaseForRemoteSign) {
                      activeCaseId = await onEnsureCaseForRemoteSign()
                    }
                    if (activeCaseId == null) {
                      setError('비대면 서명 링크를 만들려면 청구 정보를 저장해 주세요.')
                      return
                    }
                    let requestIds = person.targets
                      .filter((target) => target.state !== 'signed')
                      .map((target) => target.id)
                    if (!requestIds.length) {
                      const { requests } = await getClaimCaseSignatureStatus(token, activeCaseId)
                      const resolved = resolveSignerTargetsFromStatus(
                        person.role,
                        person.name,
                        requests,
                        caseRecord,
                      )
                      requestIds = resolved?.targets
                        .filter((target) => target.state !== 'signed')
                        .map((target) => target.id) ?? []
                    }
                    if (!requestIds.length) {
                      setError('아직 서명할 문서가 준비되지 않았습니다. 보험회사 선택 후 다시 시도해 주세요.')
                      return
                    }
                    const { url } = await createClaimCaseSignLink(token, activeCaseId, {
                      role: person.role,
                      requestIds,
                    })
                    setLinks((previous) => ({ ...previous, [padStableKey]: url }))
                  } catch (remoteError) {
                    setError(
                      remoteError instanceof Error ? remoteError.message : '링크를 만들지 못했습니다.',
                    )
                  } finally {
                    setRequesting(false)
                  }
                }}
              >
                비대면서명
              </FormButton>
              <FormButton
                htmlType="button"
                size="sm"
                variant="secondary"
                disabled={interactionLocked}
                onClick={() => {
                  pads.current.get(padStableKey)?.clear()
                  updatePending(padStableKey, false)
                  setRestoredUrls((prev) => {
                    const url = prev[padStableKey]
                    if (url) URL.revokeObjectURL(url)
                    const next = { ...prev }
                    delete next[padStableKey]
                    return next
                  })
                  setRewrites((previous) => ({ ...previous, [padStableKey]: true }))
                }}
              >
                재작성
              </FormButton>
            </div>
            {links[padStableKey] ? (
              <div className="claim-signature-remote__url">
                <FormInput readOnly value={links[padStableKey]} aria-label="비대면 서명 링크" />
                <FormButton
                  htmlType="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyTextToClipboard(links[padStableKey])}
                >
                  링크 복사
                </FormButton>
                {navigator.share ? (
                  <FormButton
                    htmlType="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void navigator
                        .share({ title: '보험금 청구 서명', url: links[padStableKey] })
                        .catch(() => {})
                    }
                  >
                    공유
                  </FormButton>
                ) : null}
              </div>
            ) : null}
            <div tabIndex={-1} id={`claim-pad-${padStableKey}`} aria-disabled={padBlocked}>
              <SignaturePad
                key={`${padStableKey}-${rewrites[padStableKey] ? 'rewrite' : 'view'}`}
                ref={(pad) => {
                  if (pad) pads.current.set(padStableKey, pad)
                  else pads.current.delete(padStableKey)
                }}
                className="claim-signature-modal__pad"
                restoredImageUrl={rewrites[padStableKey] ? null : restoredUrls[padStableKey] ?? null}
                onDirtyChange={(value) => updatePending(padStableKey, value)}
              />
            </div>
          </article>
        )
      })}
    </section>
  )
})