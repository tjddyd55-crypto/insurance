import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useDraftDepartureGuard } from '../../../navigation/draftDepartureGuard'
import { useConfirmDialog } from '../../../components/dialog'
import { FormButton } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import { formatBirthYmdDotFromSsn } from '../../customers/components/CustomerRelationSearchResultList'
import { formatCustomerPhoneUi } from '../../customers/utils/customerDisplayFormat'
import { getCustomerById } from '../../customers/api/customersApi'
import { listClaimCompanyFormFields } from '../api/claimRequestsApi'
import { fetchActiveInsurerSites, type InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
import {
  generateClaimCaseDocuments,
  getClaimCase,
  changeClaimInsured,
  createClaimCase,
  getNewClaimDraft,
  listClaimCompaniesAvailability,
  patchClaimCase,
  putClaimCaseCompanies,
  uploadClaimCaseAttachments,
  type ClaimCaseCommonData,
  type ClaimCaseRecord,
  type ClaimCompanyAvailability,
} from '../api/claimCasesApi'
import ClaimPageShell from '../components/ClaimPageShell'
import {
  isClaimRequestLocked,
  type SelectedCompanyFieldSummary,
  serializeCommonDataForSave,
  unionTemplateFieldsAcrossCompanies,
} from '../utils/claimCaseHelpers'
import type { ClaimTemplateFieldSpec } from '../utils/claimTemplateFormFields'
import { ClaimCaseCompaniesStep } from './steps/ClaimCaseCompaniesStep'
import ClaimCaseInfoStep from './steps/ClaimCaseInfoStep'
import ClaimCaseAttachmentsStep from './steps/ClaimCaseAttachmentsStep'
import ClaimCaseReviewStep from './steps/ClaimCaseReviewStep'
import ClaimCaseSignatureStep, { type ClaimCaseSignatureHandle } from './steps/ClaimCaseSignatureStep'
import '../insurance-claim-form.css'

const ANCHOR_STEPS = ['companies', 'info', 'signature', 'attachments', 'review'] as const
type AnchorStep = (typeof ANCHOR_STEPS)[number]

const ANCHOR_SECTION_ID: Record<AnchorStep, string> = {
  companies: 'claim-section-companies',
  info: 'claim-section-info',
  signature: 'claim-section-signature',
  attachments: 'claim-section-attachments',
  review: 'claim-section-review',
}

function parseCaseId(raw: string | undefined): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

function parseAnchorStep(raw: string | null): AnchorStep | null {
  const key = String(raw ?? '').trim()
  return (ANCHOR_STEPS as readonly string[]).includes(key) ? (key as AnchorStep) : null
}

function scrollToSection(sectionId: string) {
  const el = document.getElementById(sectionId)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export default function ClaimCaseWizardPage() {
  const { token } = useAuth()
  const { caseId: caseIdParam } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const caseId = parseCaseId(caseIdParam)
  const newCustomerId = caseIdParam === 'new' ? parseCaseId(searchParams.get('customerId') ?? undefined) : null
  const allowDepartureRef = useRef(false)
  const creatingRef = useRef(false)
  const newCaseIdRef = useRef<number | null>(null)
  const anchorStep = parseAnchorStep(searchParams.get('step'))

  const signature = useRef<ClaimCaseSignatureHandle>(null)
  const [signaturePending, setSignaturePending] = useState(false)
  const [finalSaving, setFinalSaving] = useState(false)
  const { confirmDialog } = useConfirmDialog()

  const [caseRecord, setCaseRecord] = useState<ClaimCaseRecord | null>(null)
  const [commonData, setCommonData] = useState<ClaimCaseCommonData | null>(null)
  const [companies, setCompanies] = useState<ClaimCompanyAvailability[]>([])
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<number[]>([])
  const [templateFields, setTemplateFields] = useState<ClaimTemplateFieldSpec[]>([])
  const [templateFieldKeys, setTemplateFieldKeys] = useState<string[]>([])
  const [selectedCompanyFieldSummaries, setSelectedCompanyFieldSummaries] = useState<
    SelectedCompanyFieldSummary[]
  >([])
  const [templateLoading, setTemplateLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [companiesBusy, setCompaniesBusy] = useState(false)
  const [error, setError] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [persistedCaseId, setPersistedCaseId] = useState<number | null>(null)
  const [pendingAttachmentFiles, setPendingAttachmentFiles] = useState<File[]>([])
  const [insurerSites, setInsurerSites] = useState<InsurerSite[]>([])
  const effectiveCaseId = caseId ?? persistedCaseId ?? newCaseIdRef.current
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const companiesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const skipCompaniesPersistRef = useRef(true)
  const lastSavedJsonRef = useRef('')
  const lastPersistedCompaniesRef = useRef('')

  const scrollToAnchor = useCallback((step: AnchorStep) => {
    scrollToSection(ANCHOR_SECTION_ID[step])
  }, [])

  const loadCase = useCallback(async () => {
    allowDepartureRef.current = false
    if (!token || (caseId == null && newCustomerId == null)) return
    setLoading(true)
    setError('')
    try {
      if (newCustomerId != null) {
        const [{ commonData: data }, availability] = await Promise.all([
          getNewClaimDraft(token, newCustomerId), listClaimCompaniesAvailability(token),
        ])
        setCaseRecord({
          id: 0, gaId: 0, customerId: newCustomerId, createdBy: null, entryType: 'new',
          sourceCaseId: null, sourceRequestId: null, customerClaimRequestId: null, status: 'draft',
          commonData: data, attachments: [], createdAt: '', updatedAt: '', appSubmittedAt: null, requests: [],
        })
        setCommonData(data)
        setCompanies(availability.companies)
        return
      }
      if (caseId == null) return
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
        selectedFromRow.length === 0 && reclaimPreset && reclaimPreset.length > 0
          ? [...new Set([...reclaimPreset, ...locked])]
          : selectedFromRow
      const nextSelected = [...new Set([...selected, ...locked])]
      setSelectedCompanyIds(nextSelected)
      lastPersistedCompaniesRef.current = JSON.stringify([...nextSelected].sort((a, b) => a - b))
      skipCompaniesPersistRef.current = true
      setDirty(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '청구 건을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [token, caseId, location.state, newCustomerId])

  useEffect(() => {
    setCaseRecord(null)
    setCommonData(null)
    setSelectedCompanyIds([])
    setTemplateFields([])
    setDirty(false)
    setPersistedCaseId(null)
    setPendingAttachmentFiles([])
    newCaseIdRef.current = null
    if (caseId == null && newCustomerId == null) return
    void loadCase()
  }, [caseId, loadCase, newCustomerId])

  useEffect(() => {
    if (!token) return
    let active = true
    void fetchActiveInsurerSites(token)
      .then((response) => {
        if (active) setInsurerSites(response.items ?? [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [token])

  useEffect(() => {
    if (!anchorStep || loading) return
    const id = window.requestAnimationFrame(() => scrollToAnchor(anchorStep))
    return () => window.cancelAnimationFrame(id)
  }, [anchorStep, loading, scrollToAnchor])

  useEffect(() => {
    if (loading || !location.hash) return
    const sectionId = location.hash.replace(/^#/, '')
    if (!sectionId.startsWith('claim-section-')) return
    const frame = window.requestAnimationFrame(() => scrollToSection(sectionId))
    return () => window.cancelAnimationFrame(frame)
  }, [location.hash, loading])

  const notifyDefaultContext = useMemo(
    () => ({
      caseStatus: caseRecord?.status,
      entryType: caseRecord?.entryType,
      requests: caseRecord?.requests,
      templateLoading,
      selectedCompanyIds,
    }),
    [caseRecord?.status, caseRecord?.entryType, caseRecord?.requests, templateLoading, selectedCompanyIds],
  )

  useEffect(() => {
    if (!token || selectedCompanyIds.length === 0) {
      setTemplateFields([])
      setTemplateFieldKeys([])
      setSelectedCompanyFieldSummaries([])
      setTemplateLoading(false)
      return
    }
    let cancelled = false
    setTemplateLoading(true)
    void (async () => {
      try {
        const perCompany: ClaimTemplateFieldSpec[][] = []
        const summaries: SelectedCompanyFieldSummary[] = []
        for (const companyId of selectedCompanyIds) {
          const fields = await listClaimCompanyFormFields(token, companyId)
          perCompany.push(fields)
          const company = companies.find((item) => item.id === companyId)
          const companyName = String(company?.companyName ?? '').trim() || `보험사 #${companyId}`
          summaries.push({
            companyId,
            companyName,
            fieldKeys: fields.map((f) => String(f.fieldKey ?? '').trim()).filter(Boolean),
          })
        }
        if (!cancelled) {
          setTemplateFields(unionTemplateFieldsAcrossCompanies(perCompany))
          setTemplateFieldKeys([
            ...new Set(perCompany.flat().map((f) => String(f.fieldKey ?? '').trim()).filter(Boolean)),
          ])
          setSelectedCompanyFieldSummaries(summaries)
        }
      } finally {
        if (!cancelled) setTemplateLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token, selectedCompanyIds, companies])

  const persistCommonData = useCallback(
    async (data: ClaimCaseCommonData, options?: { silent?: boolean }) => {
      if (!token || caseId == null) return false
      if (!options?.silent) setSaveState('saving')
      try {
        const payload = serializeCommonDataForSave(data, {
          companyFieldSummaries: selectedCompanyFieldSummaries,
          notifyContext: notifyDefaultContext,
        })
        const { case: updated } = await patchClaimCase(token, caseId, { commonData: payload })
        setCaseRecord(updated)
        setCommonData(updated.commonData)
        lastSavedJsonRef.current = JSON.stringify(updated.commonData ?? {})
        setDirty(false)
        setSaveState('saved')
        setSaveError('')
        return true
      } catch (e) {
        setSaveState('error')
        setSaveError(e instanceof Error ? e.message : '임시 저장 실패')
        return false
      }
    },
    [token, caseId, selectedCompanyFieldSummaries, notifyDefaultContext],
  )

  const persistCommonDataRef = useRef(persistCommonData)
  persistCommonDataRef.current = persistCommonData
  const caseIdRef = useRef(caseId)
  caseIdRef.current = caseId
  const tokenRef = useRef(token)
  tokenRef.current = token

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
    if (caseId != null) scheduleAutosave(next)
    else setDirty(true)
  }

  const clearPendingTimers = () => {
    if (companiesTimerRef.current) clearTimeout(companiesTimerRef.current)
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    companiesTimerRef.current = null
    saveTimerRef.current = null
  }

  const ensureCasePersisted = useCallback(
    async (options?: { navigateAfter?: boolean; data?: ClaimCaseCommonData }) => {
      const data = options?.data ?? commonData
      if (!token || !data) {
        throw new Error('청구 정보를 불러오지 못했습니다.')
      }
      if (selectedCompanyIds.length === 0) {
        throw new Error('보험회사를 하나 이상 선택해 주세요.')
      }
      if (creatingRef.current) {
        throw new Error('저장이 진행 중입니다. 잠시 후 다시 시도해 주세요.')
      }
      creatingRef.current = true
      clearPendingTimers()
      try {
        let id = caseId ?? newCaseIdRef.current ?? persistedCaseId
        if (id == null) {
          const customerIdForCreate = caseRecord?.customerId ?? newCustomerId
          if (customerIdForCreate == null) {
            throw new Error('고객 정보가 없어 청구를 저장할 수 없습니다.')
          }
          const entryType =
            caseRecord?.entryType === 'customer_app' ? 'customer_app' : 'new'
          const { case: created } = await createClaimCase(token, {
            customerId: customerIdForCreate,
            entryType,
          })
          id = created.id
          newCaseIdRef.current = id
          setPersistedCaseId(id)
        }

        const { case: patched } = await patchClaimCase(token, id, {
          commonData: serializeCommonDataForSave(data, {
            companyFieldSummaries: selectedCompanyFieldSummaries,
            notifyContext: notifyDefaultContext,
          }),
        })
        let row = patched
        const { case: withCompanies } = await putClaimCaseCompanies(token, id, selectedCompanyIds)
        row = withCompanies

        if (pendingAttachmentFiles.length > 0) {
          const upload = await uploadClaimCaseAttachments(token, id, pendingAttachmentFiles)
          row = upload.case ?? row
          setPendingAttachmentFiles([])
        }

        setCaseRecord(row)
        setCommonData(row.commonData)
        lastSavedJsonRef.current = JSON.stringify(row.commonData ?? {})
        lastPersistedCompaniesRef.current = JSON.stringify([...selectedCompanyIds].sort((a, b) => a - b))
        skipCompaniesPersistRef.current = true
        setSelectedCompanyIds((row.requests ?? []).map((request) => request.insuranceCompanyId))
        setDirty(false)

        if (signaturePending && signature.current) {
          await signature.current.save(id)
        }

        if (options?.navigateAfter && caseId == null) {
          allowDepartureRef.current = true
          navigate(`/insurance-claim/cases/${id}`, { replace: true })
          allowDepartureRef.current = false
        }

        return { id, row }
      } finally {
        creatingRef.current = false
      }
    },
    [
      token,
      commonData,
      selectedCompanyIds,
      caseId,
      persistedCaseId,
      caseRecord?.customerId,
      caseRecord?.entryType,
      newCustomerId,
      pendingAttachmentFiles,
      signaturePending,
      navigate,
      selectedCompanyFieldSummaries,
      notifyDefaultContext,
    ],
  )

  const saveNewDraft = async (data: ClaimCaseCommonData, stay = false) => {
    if (!token || newCustomerId == null || creatingRef.current) return false
    setSaveState('saving')
    setSaveError('')
    try {
      const { id } = await ensureCasePersisted({ navigateAfter: !stay, data })
      setSaveState('saved')
      if (stay) {
        setPersistedCaseId(id)
      }
      return true
    } catch (error) {
      setSaveState('error')
      setSaveError(error instanceof Error ? error.message : '임시 저장 실패')
      return false
    }
  }

  const persistCompanies = useCallback(
    async (companyIds: number[]) => {
      if (!token || caseId == null) return false
      setCompaniesBusy(true)
      setError('')
      try {
        const { case: updated } = await putClaimCaseCompanies(token, caseId, companyIds)
        setCaseRecord(updated)
        setCommonData(updated.commonData)
        lastPersistedCompaniesRef.current = JSON.stringify([...companyIds].sort((a, b) => a - b))
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : '보험회사 저장 실패')
        return false
      } finally {
        setCompaniesBusy(false)
      }
    },
    [token, caseId],
  )

  const scheduleCompaniesPersist = useCallback(
    (companyIds: number[]) => {
      const serialized = JSON.stringify([...companyIds].sort((a, b) => a - b))
      if (serialized === lastPersistedCompaniesRef.current) return
      if (companiesTimerRef.current) clearTimeout(companiesTimerRef.current)
      companiesTimerRef.current = setTimeout(() => {
        void persistCompanies(companyIds)
      }, 600)
    },
    [persistCompanies],
  )

  useEffect(() => {
    if (skipCompaniesPersistRef.current) {
      skipCompaniesPersistRef.current = false
      return
    }
    if (caseId == null || loading) return
    scheduleCompaniesPersist(selectedCompanyIds)
  }, [selectedCompanyIds, caseId, loading, scheduleCompaniesPersist])

  const pendingDataRef = useRef<ClaimCaseCommonData | null>(null)
  useEffect(() => {
    pendingDataRef.current = dirty ? commonData : null
  }, [dirty, commonData])

  useEffect(() => {
    const effectCaseId = caseId
    const effectToken = token
    const persistAtBind = persistCommonDataRef.current

    const resolvePersist = () => {
      if (effectCaseId === caseIdRef.current && effectToken === tokenRef.current) {
        return persistCommonDataRef.current
      }
      return persistAtBind
    }

    const flush = () => {
      const pending = pendingDataRef.current
      if (!pending) return
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
      pendingDataRef.current = null
      void resolvePersist()(pending, { silent: true })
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
  }, [token, caseId])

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

  const swapPeople = async (copy: boolean) => {
    if (!token || !caseRecord?.customerId || !commonData || saveState === "saving" || finalSaving || companiesBusy || signaturePending) return
    const target = commonData.contractor.customerId
    const expected = caseRecord.customerId
    if (!target || target === expected || !commonData.contractor.name.trim() || !commonData.insured.name.trim()) {
      setSaveError('고객 검색 또는 연계고객에서 다른 계약자를 선택해 주세요.')
      setSaveState('error')
      return
    }
    const next = {
      ...commonData,
      insured: { ...commonData.contractor, customerId: target, relationToInsured: '' },
      contractor: { ...commonData.insured, customerId: expected, relationToInsured: '' },
      guardianMode: 'contractor' as const,
      guardianConfirmedAsContractor: false,
      guardian: null,
    }
    if (effectiveCaseId == null) {
      setCaseRecord({ ...caseRecord, customerId: target })
      handleCommonChange(next)
      return
    }
    if (copy && pendingAttachmentFiles.length) {
      setSaveState('error')
      setSaveError('추가한 첨부파일을 먼저 저장한 후 새 청구로 복사해 주세요.')
      return
    }
    if (!await confirm({ title: copy ? '교체하여 새 청구로 저장' : '피보험자 교체',
      message: copy ? '원본을 유지하고 첨부와 입력 정보를 새 초안에 복사합니다. 서명과 PDF는 다시 작성해 주세요.' : '현재 청구를 새 피보험자의 이력으로 옮겨 저장할까요?',
      confirmLabel: '저장', cancelLabel: '취소' })) return
    clearPendingTimers()
    setFinalSaving(true)
    try {
      const { case: row } = await changeClaimInsured(token, effectiveCaseId, copy, expected, target, next, selectedCompanyIds)
      setDirty(false)
      setSaveError('')
      setSaveState('saved')
      if (copy) {
        allowDepartureRef.current = true
        navigate(`/insurance-claim/cases/${row.id}`)
      } else {
        setCaseRecord(row)
        setCommonData(row.commonData)
        lastSavedJsonRef.current = JSON.stringify(row.commonData)
      }
    } catch (error) {
      setSaveState('error')
      setSaveError(error instanceof Error ? error.message : '피보험자 변경 실패')
    } finally { setFinalSaving(false) }
  }

  const pickCustomerForRole = async (
    role: 'insured' | 'contractor' | 'beneficiary' | 'guardian',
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
    if (role === 'insured') {
      next.insured = {
        ...next.insured,
        customerId: person.customerId,
        name: person.name,
        ssn: person.ssn,
        phone: person.phone,
        address: person.address,
        job: person.job,
      }
      next.guardianConfirmedAsContractor = false
    } else if (role === 'contractor') {
      next.contractor = person
      next.contractorMode = 'different'
      next.guardianConfirmedAsContractor = false
    } else if (role === 'guardian') {
      next.guardianMode = 'custom'
      next.guardian = person
      next.guardianConfirmedAsContractor = false
    } else if (role === 'beneficiary') {
      next.beneficiary = person
      next.beneficiaryMode = 'custom'
    }
    handleCommonChange(next)
  }

  const refetchCase = useCallback(async () => {
    if (!token || caseId == null) return
    const { case: row } = await getClaimCase(token, caseId)
    setCaseRecord(row)
    setCommonData(row.commonData)
  }, [token, caseId])

  const customerId = caseRecord?.customerId
  const [registeredCustomer, setRegisteredCustomer] = useState<Awaited<ReturnType<typeof getCustomerById>>>(null)
  useEffect(() => {
    if (!token || !customerId) return
    let current = true
    void getCustomerById(token, customerId).then(customer => { if (current) setRegisteredCustomer(customer) }).catch(() => {})
    return () => { current = false }
  }, [token, customerId])
  const customer = registeredCustomer?.id === customerId && registeredCustomer ? registeredCustomer : caseRecord?.commonData?.insured
  const birth = customer?.birthDate?.match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})/)?.slice(1).join('.') || formatBirthYmdDotFromSsn(customer?.ssn)
  const customerInfo = [birth === '-' ? '' : birth, customer?.phone ? formatCustomerPhoneUi(customer.phone) : ''].filter(Boolean).join(' · ')

  const signatureStepDisabled = caseRecord?.editable === false || finalSaving

  const reviewCaseRecord = useMemo(() => {
    if (!caseRecord) return null
    if ((caseRecord.requests?.length ?? 0) > 0) return caseRecord
    if (selectedCompanyIds.length === 0) return caseRecord
    return {
      ...caseRecord,
      requests: selectedCompanyIds.map((companyId, index) => {
        const company = companies.find((item) => item.id === companyId)
        return {
          id: -(index + 1),
          insuranceCompanyId: companyId,
          companyName: company?.companyName ?? `회사 #${companyId}`,
          companyType: company?.companyType === 'life' ? 'life' : 'non_life',
          status: 'draft' as const,
          faxStatus: 'none' as const,
          downloadCount: 0,
          generated: false,
          companyOverrides: {},
        }
      }),
    }
  }, [caseRecord, companies, selectedCompanyIds])

  const handleGenerateDocuments = useCallback(async () => {
    if (!token) throw new Error('로그인이 필요합니다.')
    const { id, row } = await ensureCasePersisted({ navigateAfter: false })
    setPersistedCaseId(id)
    const result = await generateClaimCaseDocuments(token, id)
    setCaseRecord(result.case)
    setCommonData(result.case.commonData)
    if (caseId == null) {
      allowDepartureRef.current = true
      navigate(`/insurance-claim/cases/${id}`, { replace: true })
      allowDepartureRef.current = false
    } else if (result.case.id === row.id) {
      lastSavedJsonRef.current = JSON.stringify(result.case.commonData ?? {})
    }
  }, [caseId, ensureCasePersisted, navigate, token])

  const handleEnsureCaseForRemoteSign = useCallback(async () => {
    try {
      const { id } = await ensureCasePersisted({ navigateAfter: false })
      setPersistedCaseId(id)
      return id
    } catch (remoteError) {
      setSaveError(remoteError instanceof Error ? remoteError.message : '청구 저장에 실패했습니다.')
      return null
    }
  }, [ensureCasePersisted])

  const saveClaim = async (departure = false) => {
    if (!commonData || finalSaving || companiesBusy || saveState === 'saving') return false
    if (caseId == null) return saveNewDraft(commonData, departure)
    clearPendingTimers()
    setFinalSaving(true)
    try {
      if (JSON.stringify([...selectedCompanyIds].sort((a, b) => a - b)) !== lastPersistedCompaniesRef.current &&
        !await persistCompanies(selectedCompanyIds)) return false
      if (dirty && !await persistCommonData(commonData)) return false
      if (signaturePending) {
        if (!signature.current) throw new Error('서명 입력 상태를 확인하지 못했습니다.')
        await signature.current.save()
      }
      pendingDataRef.current = null
      setSaveError('')
      setSaveState('saved')
      return true
    } catch (error) {
      setSaveState('error')
      setSaveError(error instanceof Error ? error.message : '서명을 저장하지 못했습니다.')
      return false
    } finally {
      setFinalSaving(false)
    }
  }

  const companiesChanged = caseId == null
    ? selectedCompanyIds.length > 0
    : lastPersistedCompaniesRef.current !== '' &&
      JSON.stringify([...selectedCompanyIds].sort((a, b) => a - b)) !== lastPersistedCompaniesRef.current

  useDraftDepartureGuard({
    shouldBlock: () => !allowDepartureRef.current && Boolean(caseRecord) &&
      (signaturePending || dirty || companiesChanged || pendingAttachmentFiles.length > 0 ||
        finalSaving || companiesBusy || saveState === 'saving'),
    hasPendingSignature: signaturePending,
    save: () => saveClaim(true),
    discard: () => {
      clearPendingTimers()
      pendingDataRef.current = null
    },
  })

  const hasSelectedInsurers = selectedCompanyIds.length > 0
  const insurerHint = (
    <p className="claim-single-page-section__hint">보험회사를 먼저 선택해 주세요.</p>
  )

  if (caseId == null && newCustomerId == null) {
    return (
      <ClaimPageShell title="청구 작성">
        <p>잘못된 청구 건 ID입니다.</p>
      </ClaimPageShell>
    )
  }

  return (
    <ClaimPageShell
      title={customer?.name || (loading ? '불러오는 중…' : '보험금 청구')}
      subtitle={customerInfo || undefined}
      headerExtra={caseRecord?.customerId ? (
        <FormButton htmlType="button" variant="secondary" disabled={companiesBusy || saveState === 'saving'} onClick={() => navigate(`/insurance-claim/customers/${caseRecord.customerId}`)}>
          고객 통합 이력
        </FormButton>
      ) : null}
      onTabNavigate={path => navigate(path)}
      className="insurance-claim-single-page"
    >
      {confirmDialog}
      {loading ? <p>불러오는 중…</p> : null}
      {error ? <p className="claim-case-step__error">{error}</p> : null}

      {caseRecord && commonData ? (
        <div className="claim-single-page">
          <div className="claim-single-page__layout">
            <aside
              id="claim-section-companies"
              className="claim-single-page__insurers"
              aria-label="보험회사 선택"
            >
              <ClaimCaseCompaniesStep
                variant="panel"
                companies={companies}
                caseRecord={caseRecord}
                selectedIds={selectedCompanyIds}
                busy={companiesBusy || (caseId == null && saveState === 'saving')}
                error={error}
                onToggle={toggleCompany}
                onClearAll={clearCompanies}
                insurerSites={insurerSites}
                authToken={token ?? undefined}
              />
            </aside>

            <div className="claim-single-page__sections">
              <div className="claim-single-page-section claim-single-page-section--mobile-insurers">
                <ClaimCaseCompaniesStep
                  variant="panel"
                  companies={companies}
                  caseRecord={caseRecord}
                  selectedIds={selectedCompanyIds}
                  busy={companiesBusy || (caseId == null && saveState === 'saving')}
                  error={error}
                  onToggle={toggleCompany}
                  onClearAll={clearCompanies}
                  insurerSites={insurerSites}
                  authToken={token ?? undefined}
                />
              </div>

              <div className="claim-single-page-section">
                <h2 className="claim-single-page-section__title">청구 정보</h2>
                <ClaimCaseInfoStep
                  variant="embedded"
                  commonData={commonData}
                  templateFields={templateFields}
                  templateFieldKeys={templateFieldKeys}
                  selectedCompanyFieldSummaries={selectedCompanyFieldSummaries}
                  templateLoading={templateLoading}
                  disabled={caseRecord.editable === false || finalSaving || (caseId == null && saveState === 'saving')}
                  saveState={saveState}
                  saveError={saveError}
                  overflowFieldKey={null}
                  onSwap={signaturePending ? undefined : copy => void swapPeople(copy)}
                  canReplace={!caseId || (caseRecord.status === 'draft' && caseRecord.requests.every(row => row.status === 'draft'))}
                  insuredCustomerId={caseRecord.customerId ?? undefined}
                  onPickCustomerForRole={(role, id) => void pickCustomerForRole(role, id)}
                  onChange={handleCommonChange}
                  onSaveNow={() => void (caseId == null ? saveNewDraft(commonData) : persistCommonData(commonData))}
                  onNext={() => {}}
                  token={token ?? undefined}
                  caseId={effectiveCaseId ?? undefined}
                  caseRequests={caseRecord.requests}
                  notifyDefaultContext={notifyDefaultContext}
                  onCaseUpdated={(row) => {
                    setCaseRecord(row)
                    void refetchCase()
                  }}
                />
              </div>

              <div className="claim-single-page-section">
                <h2 className="claim-single-page-section__title">서명</h2>
                {!hasSelectedInsurers ? insurerHint : null}
                {token ? (
                  <ClaimCaseSignatureStep
                    ref={signature}
                    onPendingChange={setSignaturePending}
                    token={token}
                    caseId={caseId ?? persistedCaseId}
                    caseRecord={caseRecord}
                    commonData={commonData}
                    disabled={signatureStepDisabled}
                    onEnsureCaseForRemoteSign={handleEnsureCaseForRemoteSign}
                  />
                ) : null}
              </div>

              <div className="claim-single-page-section">
                <h2 className="claim-single-page-section__title">첨부자료</h2>
                {!hasSelectedInsurers ? insurerHint : null}
                {token ? (
                  <ClaimCaseAttachmentsStep
                    variant="embedded"
                    token={token}
                    caseId={caseId ?? persistedCaseId}
                    caseRecord={caseRecord}
                    pendingFiles={pendingAttachmentFiles}
                    onPendingFilesChange={setPendingAttachmentFiles}
                    onCaseUpdated={(row) => {
                      setCaseRecord(row)
                      setCommonData(row.commonData)
                      void refetchCase()
                    }}
                  />
                ) : null}
              </div>

              <div className="claim-single-page-section">
                <h2 className="claim-single-page-section__title">최종 확인·PDF</h2>
                {!hasSelectedInsurers ? insurerHint : null}
                {hasSelectedInsurers && token && reviewCaseRecord ? (
                  <ClaimCaseReviewStep
                    variant="embedded"
                    token={token}
                    caseId={effectiveCaseId ?? 0}
                    caseRecord={reviewCaseRecord}
                    saveState={saveState}
                    generateDisabled={finalSaving || companiesBusy}
                    layoutCheckEnabled={(effectiveCaseId ?? 0) > 0}
                    onGenerateDocuments={handleGenerateDocuments}
                    onCaseUpdated={(row) => {
                      setCaseRecord(row)
                      setCommonData(row.commonData)
                    }}
                    onGoInfo={() => scrollToAnchor('info')}
                    onGoSignature={() => scrollToAnchor('signature')}
                    onGoAttachments={() => scrollToAnchor('attachments')}
                  />
                ) : null}
              </div>
              {caseRecord.editable !== false ? (
                <footer className="claim-case-step__save-row">
                  {saveError ? <p role="alert">{saveError}</p> : null}
                  <FormButton htmlType="button" variant="secondary" disabled={finalSaving || saveState === 'saving'}
                    onClick={() => navigate('/insurance-claim/requests')}>나가기</FormButton>
                  <FormButton htmlType="button" variant="primary" loading={finalSaving || saveState === 'saving'}
                    disabled={companiesBusy} onClick={() => void saveClaim()}>저장</FormButton>
                </footer>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </ClaimPageShell>
  )
}