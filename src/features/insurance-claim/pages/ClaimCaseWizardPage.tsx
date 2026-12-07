import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { getCustomerById, searchCustomers } from '../../customers/api/customersApi'
import { listCustomerRelations } from '../../customers/api/customerExtraApi'
import { listClaimCompanyFormFields } from '../api/claimRequestsApi'
import {
  getClaimCase,
  listClaimCompaniesAvailability,
  patchClaimCase,
  putClaimCaseCompanies,
  type ClaimCaseCommonData,
  type ClaimCaseRecord,
  type ClaimCompanyAvailability,
} from '../api/claimCasesApi'
import InsuranceClaimSubnav from '../components/InsuranceClaimSubnav'
import { isClaimRequestLocked, serializeCommonDataForSave, unionTemplateFieldsAcrossCompanies } from '../utils/claimCaseHelpers'
import type { ClaimTemplateFieldSpec } from '../utils/claimTemplateFormFields'
import { ClaimCaseCompaniesStep } from './steps/ClaimCaseCompaniesStep'
import ClaimCaseInfoStep from './steps/ClaimCaseInfoStep'
import ClaimCaseAttachmentsStep from './steps/ClaimCaseAttachmentsStep'
import ClaimCaseReviewStep from './steps/ClaimCaseReviewStep'
import ClaimCaseSignatureStep from './steps/ClaimCaseSignatureStep'
import '../insurance-claim-form.css'

const STEPS = ['companies', 'info', 'signature', 'attachments', 'review'] as const
type WizardStep = (typeof STEPS)[number]

const STEP_LABELS: Record<WizardStep, string> = {
  companies: '보험회사 선택',
  info: '청구 정보',
  signature: '서명',
  attachments: '첨부',
  review: '최종 확인',
}

function parseCaseId(raw: string | undefined): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

function parseStep(raw: string | null): WizardStep {
  const key = String(raw ?? 'companies').trim()
  return (STEPS as readonly string[]).includes(key) ? (key as WizardStep) : 'companies'
}

export default function ClaimCaseWizardPage() {
  const { token } = useAuth()
  const { caseId: caseIdParam } = useParams()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const caseId = parseCaseId(caseIdParam)
  const step = parseStep(searchParams.get('step'))

  const [caseRecord, setCaseRecord] = useState<ClaimCaseRecord | null>(null)
  const [commonData, setCommonData] = useState<ClaimCaseCommonData | null>(null)
  const [companies, setCompanies] = useState<ClaimCompanyAvailability[]>([])
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<number[]>([])
  const [templateFields, setTemplateFields] = useState<ClaimTemplateFieldSpec[]>([])
  const [templateLoading, setTemplateLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [customerQuery, setCustomerQuery] = useState('')
  const [customerMatches, setCustomerMatches] = useState<Array<{ id: number; name: string; phone?: string }>>([])
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSavedJsonRef = useRef('')

  const goStep = useCallback(
    (next: WizardStep) => {
      if (caseId == null) return
      setSearchParams({ step: next }, { replace: true })
    },
    [caseId, setSearchParams],
  )

  const loadCase = useCallback(async () => {
    if (!token || caseId == null) return
    setLoading(true)
    setError('')
    try {
      const [{ case: row }, availability] = await Promise.all([
        getClaimCase(token, caseId),
        listClaimCompaniesAvailability(token),
      ])
      setCaseRecord(row)
      setCommonData(row.commonData)
      lastSavedJsonRef.current = JSON.stringify(row.commonData ?? {})
      setCompanies(availability.companies)
      const locked = new Set(
        (row.requests ?? []).filter((r) => isClaimRequestLocked(r.status)).map((r) => r.insuranceCompanyId),
      )
      const reclaimPreset = (location.state as { previousCompanyIds?: number[] } | null)?.previousCompanyIds
      const selectedFromRow = (row.requests ?? []).map((r) => r.insuranceCompanyId)
      const selected =
        reclaimPreset && reclaimPreset.length > 0
          ? [...new Set([...reclaimPreset, ...locked])]
          : selectedFromRow
      setSelectedCompanyIds([...new Set([...selected, ...locked])])
      setDirty(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '청구 건을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token, caseId, location.state])

  useEffect(() => {
    setCaseRecord(null)
    setCommonData(null)
    setSelectedCompanyIds([])
    setTemplateFields([])
    setCustomerMatches([])
    setDirty(false)
    if (caseId == null) return
    void loadCase()
  }, [caseId, loadCase])

  useEffect(() => {
    if (!token || selectedCompanyIds.length === 0) {
      setTemplateFields([])
      return
    }
    let cancelled = false
    setTemplateLoading(true)
    void (async () => {
      try {
        const perCompany: ClaimTemplateFieldSpec[][] = []
        for (const companyId of selectedCompanyIds) {
          const fields = await listClaimCompanyFormFields(token, companyId)
          perCompany.push(fields)
        }
        if (!cancelled) {
          setTemplateFields(unionTemplateFieldsAcrossCompanies(perCompany))
        }
      } finally {
        if (!cancelled) setTemplateLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token, selectedCompanyIds])

  const persistCommonData = useCallback(
    async (data: ClaimCaseCommonData, options?: { silent?: boolean }) => {
      if (!token || caseId == null) return
      if (!options?.silent) setSaveState('saving')
      try {
        const payload = serializeCommonDataForSave(data)
        const { case: updated } = await patchClaimCase(token, caseId, { commonData: payload })
        setCaseRecord(updated)
        setCommonData(updated.commonData)
        lastSavedJsonRef.current = JSON.stringify(updated.commonData ?? {})
        setDirty(false)
        setSaveState('saved')
        setSaveError('')
      } catch (e) {
        setSaveState('error')
        setSaveError(e instanceof Error ? e.message : '임시 저장 실패')
      }
    },
    [token, caseId],
  )

  const scheduleAutosave = useCallback(
    (data: ClaimCaseCommonData) => {
      setDirty(true)
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      saveTimerRef.current = setTimeout(() => {
        void persistCommonData(data, { silent: true })
      }, 1500)
    },
    [persistCommonData],
  )

  const handleCommonChange = (next: ClaimCaseCommonData) => {
    setCommonData(next)
    scheduleAutosave(next)
  }

  // 앱 공통 정책상 beforeunload 대화상자는 추가하지 않는다(nativeDialogAudit).
  // 대신 화면 이탈·백그라운드 전환·언마운트 시 대기 중인 임시저장을 즉시 실행한다.
  const pendingDataRef = useRef<ClaimCaseCommonData | null>(null)
  useEffect(() => {
    pendingDataRef.current = dirty ? commonData : null
  }, [dirty, commonData])

  useEffect(() => {
    const flush = () => {
      const pending = pendingDataRef.current
      if (!pending) return
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
      pendingDataRef.current = null
      void persistCommonData(pending, { silent: true })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [persistCommonData])

  const toggleCompany = (companyId: number) => {
    setSelectedCompanyIds((prev) => {
      if (prev.includes(companyId)) return prev.filter((id) => id !== companyId)
      return [...prev, companyId]
    })
  }

  const clearCompanies = () => {
    const locked = new Set(
      (caseRecord?.requests ?? [])
        .filter((r) => isClaimRequestLocked(r.status))
        .map((r) => r.insuranceCompanyId),
    )
    setSelectedCompanyIds([...locked])
  }

  const saveCompaniesAndNext = async () => {
    if (!token || caseId == null) return
    setBusy(true)
    setError('')
    try {
      const { case: updated } = await putClaimCaseCompanies(token, caseId, selectedCompanyIds)
      setCaseRecord(updated)
      goStep('info')
    } catch (e) {
      setError(e instanceof Error ? e.message : '보험회사 저장 실패')
    } finally {
      setBusy(false)
    }
  }

  const findCustomers = async () => {
    if (!token || !caseRecord?.customerId) return
    const q = customerQuery.trim()
    const [found, relations] = await Promise.all([
      searchCustomers(token, q, { limit: 10 }),
      listCustomerRelations(token, caseRecord.customerId).catch(() => []),
    ])
    const relationIds = new Set(relations.map((r) => r.relatedCustomerId))
    const sorted = [...found].sort((a, b) => {
      const aRel = relationIds.has(a.id) ? 0 : 1
      const bRel = relationIds.has(b.id) ? 0 : 1
      return aRel - bRel
    })
    setCustomerMatches(sorted.map((c) => ({ id: c.id, name: c.name, phone: c.phone })))
  }

  const pickCustomerForRole = async (
    role: 'contractor' | 'beneficiary' | 'holder',
    customerId: number,
  ) => {
    if (!token || !commonData) return
    const customer = await getCustomerById(token, customerId)
    if (!customer) return
    const person = {
      customerId: customer.id,
      name: customer.name ?? '',
      ssn: customer.ssn ?? '',
      phone: customer.phone ?? '',
      address: customer.address ?? '',
      job: customer.job ?? '',
      relationToInsured: '',
    }
  const next = { ...commonData }
  if (role === 'contractor') {
    next.contractor = person
    next.contractorMode = 'different'
  } else if (role === 'beneficiary') {
    next.beneficiary = person
    next.beneficiaryMode = 'custom'
  } else if (role === 'holder') {
    next.paymentData = {
      ...next.paymentData,
      holderMode: 'custom',
      accountHolder: person.name,
      holderSsn: person.ssn,
    }
  }
    handleCommonChange(next)
  }

  const customerLabel = useMemo(() => {
    if (!caseRecord?.customerId) return ''
    return `고객 #${caseRecord.customerId}`
  }, [caseRecord?.customerId])

  if (caseId == null) {
    return (
      <main className="page insurance-claim-page">
        <p>잘못된 청구 건 ID입니다.</p>
      </main>
    )
  }

  return (
    <main className="page insurance-claim-page insurance-claim-wizard-page">
      <InsuranceClaimSubnav />
      <header className="page-header">
        <h1>청구 작성</h1>
        <p>
          {customerLabel}
          {caseRecord ? ` · 건 #${caseRecord.id}` : null}
        </p>
        {caseRecord?.customerId ? (
          <Link to={`/insurance-claim/customers/${caseRecord.customerId}`}>고객 통합 이력</Link>
        ) : null}
      </header>

      <nav className="claim-wizard-steps" aria-label="작성 단계">
        {STEPS.map((key) => (
          <button
            key={key}
            type="button"
            className={`claim-wizard-steps__item${step === key ? ' is-active' : ''}`}
            onClick={() => goStep(key)}
          >
            {STEP_LABELS[key]}
          </button>
        ))}
      </nav>

      {loading ? <p>불러오는 중…</p> : null}
      {error ? <p className="claim-case-step__error">{error}</p> : null}

      {caseRecord && commonData && step === 'companies' ? (
        <ClaimCaseCompaniesStep
          companies={companies}
          caseRecord={caseRecord}
          selectedIds={selectedCompanyIds}
          busy={busy}
          error={error}
          onToggle={toggleCompany}
          onClearAll={clearCompanies}
          onNext={() => void saveCompaniesAndNext()}
        />
      ) : null}

      {caseRecord && commonData && step === 'info' ? (
        <ClaimCaseInfoStep
          commonData={commonData}
          templateFields={templateFields}
          templateLoading={templateLoading}
          disabled={caseRecord.status === 'generated'}
          saveState={saveState}
          saveError={saveError}
          overflowFieldKey={null}
          customerMatches={customerMatches}
          customerQuery={customerQuery}
          onCustomerQueryChange={setCustomerQuery}
          onCustomerSearch={() => void findCustomers()}
          onPickCustomerForRole={(role, id) => void pickCustomerForRole(role, id)}
          onChange={handleCommonChange}
          onSaveNow={() => void persistCommonData(commonData)}
          token={token ?? undefined}
          caseId={caseId ?? undefined}
          caseRequests={caseRecord.requests}
          onCaseUpdated={setCaseRecord}
          onNext={() => {
            void persistCommonData(commonData).then(() => goStep('signature'))
          }}
        />
      ) : null}

      {caseRecord && token && caseId != null && step === 'signature' ? (
        <ClaimCaseSignatureStep
          token={token}
          caseId={caseId}
          caseRecord={caseRecord}
          onBack={() => goStep('info')}
          onNext={() => goStep('attachments')}
        />
      ) : null}
      {caseRecord && token && caseId != null && step === 'attachments' ? (
        <ClaimCaseAttachmentsStep
          token={token}
          caseId={caseId}
          caseRecord={caseRecord}
          onCaseUpdated={(row) => {
            setCaseRecord(row)
            setCommonData(row.commonData)
          }}
          onBack={() => goStep('signature')}
          onNext={() => goStep('review')}
        />
      ) : null}
      {caseRecord && token && step === 'review' ? (
        <ClaimCaseReviewStep
          token={token}
          caseId={caseId}
          caseRecord={caseRecord}
          onCaseUpdated={(row) => {
            setCaseRecord(row)
            setCommonData(row.commonData)
          }}
          onGoInfo={() => goStep('info')}
          onGoSignature={() => goStep('signature')}
          onGoAttachments={() => goStep('attachments')}
        />
      ) : null}
    </main>
  )
}