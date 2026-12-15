import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { EmptyState, LoadingState, StatusMessage } from '../../../components/feedback'
import FileUploader from '../../../components/common/FileUploader'
import { FieldWrapper, FormButton, FormInput, FormSelect } from '../../../components/form'
import { useAuth } from '../../auth/AuthProvider'
import {
  fetchGaCustomerExcelSettings,
  saveGaCustomerExcelSettings,
  uploadGaCustomerExcelSample,
  type GaCustomerExcelSettingsDto,
} from '../api/gaCustomerExcelAdminApi'
import { listGaCompanies, patchGaCompany, type GaCompanyRow } from '../../auth/authApi'
import { formatKstDateTimeDisplay } from '../../../utils/displayDateTime'
import { GaGaAdminAccountsPanel } from '../components/GaGaAdminAccountsPanel'
import GaDelegateManagementPage from './GaDelegateManagementPage'
import { buildBillingPlanSelectOptions } from '../../billing/components/BillingPlanFormDialog'
import {
  fetchAdminBillingPlans,
  fetchAdminGaBillingPlans,
  updateAdminGaBillingPlan,
  type BillingPlanAdminRow,
  type GaBillingPlanAdminRow,
} from '../../billing/api/billingApi'

type TabKey = 'billing' | 'delegates' | 'excel' | 'customerDb'

const DB_FIELD_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '(매칭 없음)' },
  { value: 'name', label: '이름' },
  { value: 'birth_date', label: '생년월일' },
  { value: 'ssn', label: '주민번호' },
  { value: 'phone', label: '연락처' },
]

export default function GaCompanyManagePage() {
  const { gaId: gaIdParam } = useParams()
  const gaId = Number(gaIdParam)
  const location = useLocation()
  const { token, user } = useAuth()
  const [tab, setTab] = useState<TabKey>('delegates')
  const [planRows, setPlanRows] = useState<BillingPlanAdminRow[]>([])
  const [gaBilling, setGaBilling] = useState<GaBillingPlanAdminRow | null>(null)
  const [planDraft, setPlanDraft] = useState('')
  const [yearlyPlanDraft, setYearlyPlanDraft] = useState('')
  const [billingMessage, setBillingMessage] = useState('')
  const [billingBusy, setBillingBusy] = useState(false)
  const [gaMeta, setGaMeta] = useState<{ name: string; code: string } | null>(null)
  const [settings, setSettings] = useState<GaCustomerExcelSettingsDto | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [sampleBusy, setSampleBusy] = useState(false)
  const [sampleFile, setSampleFile] = useState<File | null>(null)
  const [status, setStatus] = useState('')

  const stateMeta = location.state as { name?: string; code?: string } | undefined
  const [acceptsSignup, setAcceptsSignup] = useState<boolean | null>(null)
  const [isGeneralGa, setIsGeneralGa] = useState(false)
  const [signupSaving, setSignupSaving] = useState(false)
  const [signupMsg, setSignupMsg] = useState('')

  const loadGaMeta = useCallback(async () => {
    if (!token?.trim() || !Number.isFinite(gaId) || gaId < 1) {
      return
    }
    try {
      const list = await listGaCompanies(token)
      const row = list.find((r: GaCompanyRow) => Number(r.id) === gaId)
      if (row) {
        setGaMeta({ name: row.name, code: row.code })
        setAcceptsSignup(row.accepts_partner_signup === true)
        setIsGeneralGa(String(row.code ?? '').toUpperCase() === 'GENERAL')
      } else if (stateMeta?.name && stateMeta?.code) {
        setGaMeta({ name: stateMeta.name, code: stateMeta.code })
      }
    } catch {
      /* ignore */
    }
  }, [token, gaId, stateMeta?.name, stateMeta?.code])

  const loadSettings = useCallback(async () => {
    if (!token?.trim() || !Number.isFinite(gaId) || gaId < 1) {
      return
    }
    setLoadErr('')
    setLoading(true)
    try {
      const s = await fetchGaCustomerExcelSettings(token, gaId)
      setSettings(s)
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : '설정을 불러오지 못했습니다.')
      setSettings(null)
    } finally {
      setLoading(false)
    }
  }, [token, gaId])

  const loadBilling = useCallback(async () => {
    if (!token?.trim()) return
    try {
      const [plans, rows] = await Promise.all([fetchAdminBillingPlans(token), fetchAdminGaBillingPlans(token)])
      const row = rows.gaPlans.find((item) => item.gaId === gaId) ?? null
      setPlanRows(
        plans.plans.filter(
          (plan) =>
            plan.isActive ||
            plan.dbCode === 'insurance_basic' ||
            plan.dbCode === row?.defaultPlanCode ||
            plan.dbCode === row?.yearlyPlanCode,
        ),
      )
      setGaBilling(row)
      setPlanDraft(row?.defaultPlanCode ?? '')
      setYearlyPlanDraft(row?.yearlyPlanCode ?? '')
    } catch (error) {
      setBillingMessage(error instanceof Error ? error.message : 'GA 요금 정보를 불러오지 못했습니다.')
    }
  }, [token, gaId])

  useEffect(() => { void loadBilling() }, [loadBilling])

  const saveBilling = async () => {
    if (!token?.trim() || billingBusy) return
    setBillingBusy(true)
    setBillingMessage('')
    try {
      await updateAdminGaBillingPlan(token, gaId, {
        monthlyPlanCode: planDraft || null,
        yearlyPlanCode: yearlyPlanDraft || null,
      })
      setBillingMessage('GA 요금제 지정이 저장되었습니다.')
      await loadBilling()
    } catch (error) {
      setBillingMessage(error instanceof Error ? error.message : '저장에 실패했습니다.')
    } finally {
      setBillingBusy(false)
    }
  }

  useEffect(() => {
    void loadGaMeta()
  }, [loadGaMeta])

  const toggleAcceptsSignup = async () => {
    if (!token || acceptsSignup == null) return
    setSignupSaving(true)
    setSignupMsg('')
    try {
      const updated = await patchGaCompany(token, gaId, { accepts_partner_signup: !acceptsSignup })
      setAcceptsSignup(updated.accepts_partner_signup === true)
      setSignupMsg(updated.accepts_partner_signup ? '가입 신청을 허용했습니다.' : '가입 신청을 막았습니다.')
    } catch (e) {
      setSignupMsg(e instanceof Error ? e.message : '변경에 실패했습니다.')
    } finally {
      setSignupSaving(false)
    }
  }

  useEffect(() => {
    if (user?.role !== 'SUPER_ADMIN') {
      return
    }
    void loadSettings()
  }, [user?.role, loadSettings])

  const [featureEnabled, setFeatureEnabled] = useState(false)
  const [matchByCol, setMatchByCol] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!settings) {
      return
    }
    setFeatureEnabled(settings.featureEnabled)
    const m: Record<string, string> = {}
    for (const c of settings.sampleColumns) {
      m[c.id] = ''
    }
    for (const r of settings.matchRules) {
      m[r.columnId] = r.dbField
    }
    setMatchByCol(m)
  }, [settings])

  const summaryText = useMemo(() => {
    if (!settings) {
      return ''
    }
    const parts = [
      `설정 완료: ${settings.configReady ? '예' : '아니오'}`,
      `DB 매칭: ${settings.matchRuleCount}개`,
    ]
    return parts.join(' · ')
  }, [settings])

  const onSample = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!token?.trim()) {
      return
    }
    const file = sampleFile
    if (!file || !file.size) {
      setStatus('파일을 선택해 주세요.')
      return
    }
    setSampleBusy(true)
    setStatus('')
    try {
      const r = await uploadGaCustomerExcelSample(token, gaId, file)
      setSettings(r.settings)
      setStatus('샘플 분석이 반영되었습니다. 조회·표시 설정 후 저장해 주세요.')
      setSampleFile(null)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '샘플 업로드에 실패했습니다.')
    } finally {
      setSampleBusy(false)
    }
  }

  const onSave = async () => {
    if (!token?.trim() || !settings) {
      return
    }
    const matchRules = Object.entries(matchByCol)
      .filter(([, db]) => db && db.trim())
      .map(([columnId, dbField]) => ({ columnId, dbField: dbField.trim() }))
    setSaving(true)
    setStatus('')
    try {
      const r = await saveGaCustomerExcelSettings(token, gaId, {
        featureEnabled,
        matchRules,
      })
      setSettings(r.settings)
      setStatus('저장되었습니다.')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '저장에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }

  if (user?.role !== 'SUPER_ADMIN') {
    return (
      <main className="page page--with-back">
        <header className="page-header">
          <h1>GA 관리</h1>
          <p>전체 관리자만 접근할 수 있습니다.</p>
        </header>
      </main>
    )
  }

  if (!Number.isFinite(gaId) || gaId < 1) {
    return (
      <main className="page page--with-back">
        <p>잘못된 GA입니다.</p>
        <Link to="/admin/ga">목록으로</Link>
      </main>
    )
  }

  return (
    <main className="page page--with-back admin-ga-management">
      <header className="page-header">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'baseline' }}>
          <Link to="/admin/ga" className="text-sm text-[var(--text-secondary)]">
            ← GA 목록
          </Link>
        </div>
        <h1 style={{ marginTop: 8 }}>GA 상세 관리</h1>
        <p>
          {gaMeta ? (
            <>
              <strong>{gaMeta.name}</strong> ({gaMeta.code}) · ID {gaId}
            </>
          ) : (
            <>GA #{gaId}</>
          )}
        </p>
      </header>

      {!isGeneralGa && acceptsSignup != null ? (
        <section
          className="card auth-card"
          style={{ maxWidth: 'none', margin: '0 0 12px', padding: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
          aria-label="가입 신청 허용"
        >
          <div style={{ flex: '1 1 240px' }}>
            <strong>가입 신청 허용</strong>{' '}
            <span className={acceptsSignup ? 'status' : 'text-[var(--text-sub)]'}>{acceptsSignup ? 'ON' : 'OFF'}</span>
            <p className="text-xs text-[var(--text-sub)]" style={{ margin: '4px 0 0' }}>
              ON이면 회원가입의 제휴 GA 검색에 노출되고 승인 가입 신청을 받습니다. GA 활성 상태·공식 가입 링크와는 별개입니다.
            </p>
            {signupMsg ? <p className="text-xs" style={{ margin: '4px 0 0' }}>{signupMsg}</p> : null}
          </div>
          <FormButton
            htmlType="button"
            variant={acceptsSignup ? 'secondary' : 'primary'}
            className={acceptsSignup ? 'button button--secondary' : 'button button--primary'}
            disabled={signupSaving}
            onClick={() => void toggleAcceptsSignup()}
            role="switch"
            aria-checked={acceptsSignup}
          >
            {acceptsSignup ? '허용 끄기' : '허용 켜기'}
          </FormButton>
        </section>
      ) : null}

      <div className="card auth-card" style={{ maxWidth: 'none', margin: 0, padding: 12 }}>
        <div
          role="tablist"
          aria-label="GA-detail-tabs"
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 16,
            position: 'relative',
            zIndex: 1,
          }}
        >
          <FormButton
            htmlType="button"
            variant={tab === 'billing' ? 'primary' : 'secondary'}
            className={tab === 'billing' ? 'button button--primary' : 'button button--secondary'}
            onClick={() => setTab('billing')}
          >
            요금제
          </FormButton>
          <FormButton
            htmlType="button"
            variant={tab === 'delegates' ? 'primary' : 'secondary'}
            className={tab === 'delegates' ? 'button button--primary' : 'button button--secondary'}
            onClick={() => setTab('delegates')}
          >
            담당자 관리
          </FormButton>
          <FormButton
            htmlType="button"
            variant={tab === 'customerDb' ? 'primary' : 'secondary'}
            className={tab === 'customerDb' ? 'button button--primary' : 'button button--secondary'}
            onClick={(ev) => {
              ev.stopPropagation()
              setTab('customerDb')
            }}
          >
            고객 DB 관리
          </FormButton>
          <FormButton
            htmlType="button"
            variant={tab === 'excel' ? 'primary' : 'secondary'}
            className={tab === 'excel' ? 'button button--primary' : 'button button--secondary'}
            onClick={(ev) => {
              ev.stopPropagation()
              setTab('excel')
            }}
          >
            고객 엑셀 관리
          </FormButton>
        </div>

        {loadErr ? <StatusMessage message={loadErr} tone="error" className="mb-2" /> : null}

        {tab === 'billing' ? (
          <section className="admin-data-card">
            <h2 className="admin-data-card__title">GA 요금제 지정</h2>
            <p>
              월간·연간 요금제를 각각 지정할 수 있습니다. 미지정 시 월간은 보험 CRM 기본, 연간은 시스템 기본 연간 요금제가
              적용됩니다.
            </p>
            <p>
              <strong>월간 적용:</strong> {gaBilling?.displayPriceWithVatNote ?? '불러오는 중…'}
              {gaBilling?.usesInsuranceBasicFallback ? ' · CRM 기본 상속' : ''}
            </p>
            <p>
              <strong>연간 적용:</strong>{' '}
              {gaBilling?.yearlyTotalAmount != null
                ? `${gaBilling.yearlyPlanLabel ?? gaBilling.effectiveYearlyPlanCode ?? ''} ${gaBilling.yearlyTotalAmount.toLocaleString('ko-KR')}원`
                : '불러오는 중…'}
              {gaBilling?.usesDefaultYearlyFallback ? ' · 시스템 기본 연간' : ''}
            </p>
            <div className="billing-page__actions">
              <FieldWrapper label="월간 요금제">
                <FormSelect
                  value={planDraft}
                  data-testid="ga-monthly-plan-select"
                  onChange={(event) => setPlanDraft(event.target.value)}
                  options={[
                    { value: '', label: '보험 CRM 기본 요금제 상속' },
                    ...buildBillingPlanSelectOptions(planRows, [planDraft], { cycle: 'monthly' }),
                  ]}
                />
              </FieldWrapper>
              <FieldWrapper label="연간 요금제">
                <FormSelect
                  value={yearlyPlanDraft}
                  data-testid="ga-yearly-plan-select"
                  onChange={(event) => setYearlyPlanDraft(event.target.value)}
                  options={[
                    { value: '', label: '시스템 기본 연간 요금제 (insurance_annual)' },
                    ...buildBillingPlanSelectOptions(planRows, [yearlyPlanDraft], { cycle: 'yearly' }),
                  ]}
                />
              </FieldWrapper>
              <FormButton htmlType="button" variant="secondary" disabled={billingBusy} onClick={() => void saveBilling()}>
                저장
              </FormButton>
            </div>
            {billingMessage ? <p role="status">{billingMessage}</p> : null}
          </section>
        ) : null}

        {tab === 'delegates' ? (
          <>
            <GaGaAdminAccountsPanel gaId={gaId} />
            <GaDelegateManagementPage gaId={gaId} embedded staffOnly />
          </>
        ) : null}

        {tab === 'customerDb' ? (
          <p className="text-sm text-[var(--text-secondary)]" style={{ lineHeight: 1.6 }}>
            고객 등록·검색·수정은 설계사 화면의 <strong>고객관리</strong> 메뉴에서 수행합니다. 이 탭은 GA별 안내용으로 두었으며,
            추후 GA 전용 고객 DB 기능이 생기면 이 영역에 연결할 수 있습니다.
          </p>
        ) : null}

        {tab === 'excel' ? (
          <>
            <StatusMessage message={status} tone="default" className="mb-2" />
            {loading ? (
              <LoadingState message="불러오는 중…" />
            ) : !settings ? (
              <EmptyState message="설정을 불러오지 못했습니다." />
            ) : (
              <div className="flex flex-col gap-4">
                <section className="border border-[var(--border-default)] rounded-md p-3">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-2">1. 기능 사용 여부</h2>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <FormInput
                      type="checkbox"
                      checked={featureEnabled}
                      onChange={(ev) => setFeatureEnabled(ev.target.checked)}
                      className="shrink-0"
                    />
                    고객 엑셀 기능 사용
                  </label>
                </section>

                <section className="border border-[var(--border-default)] rounded-md p-3">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-2">2. 설정 상태 요약</h2>
                  <p className="text-sm text-[var(--text-secondary)]">{summaryText}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    마지막 수정: {formatKstDateTimeDisplay(settings.updatedAt, '—')}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    샘플 파일: {settings.sampleOriginalFilename || '—'} (
                    {formatKstDateTimeDisplay(settings.sampleUploadedAt, '—')})
                  </p>
                </section>

                <section className="border border-[var(--border-default)] rounded-md p-3">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-2">3. 샘플 엑셀 업로드 (설정용)</h2>
                  <form onSubmit={(ev) => void onSample(ev)} className="flex flex-wrap items-end gap-2">
                    <FieldWrapper label="파일 (.xlsx / .xls)">
                      <FileUploader
                        accept=".xlsx,.xls"
                        multiple={false}
                        onFiles={(files) => setSampleFile(files[0] ?? null)}
                        selectedNames={sampleFile ? [sampleFile.name] : []}
                        primaryHint="파일을 드래그하거나 클릭하여 업로드"
                        hintLines={['XLS · XLSX']}
                      />
                    </FieldWrapper>
                    <FormButton htmlType="submit" variant="secondary" disabled={sampleBusy}>
                      업로드 후 분석
                    </FormButton>
                  </form>
                </section>

                <section className="border border-[var(--border-default)] rounded-md p-3">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3">4. 조회 매핑 설정</h2>
                  {settings.sampleColumns.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)]">먼저 샘플 엑셀을 업로드하면 컬럼 목록이 표시됩니다.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="admin-data-table" style={{ minWidth: 480 }}>
                        <thead>
                          <tr>
                            <th>엑셀 컬럼명</th>
                            <th>고객 DB 매칭</th>
                          </tr>
                        </thead>
                        <tbody>
                          {settings.sampleColumns.map((c) => (
                            <tr key={c.id}>
                              <td>{c.header}</td>
                              <td>
                                <FormSelect
                                  className="admin-form-input"
                                  value={matchByCol[c.id] ?? ''}
                                  onChange={(ev) =>
                                    setMatchByCol((prev) => ({
                                      ...prev,
                                      [c.id]: ev.target.value,
                                    }))
                                  }
                                  options={DB_FIELD_OPTIONS}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>


                <div className="flex gap-2">
                  <FormButton htmlType="button" variant="primary" disabled={saving} onClick={() => void onSave()}>
                    저장
                  </FormButton>
                  <FormButton htmlType="button" variant="secondary" disabled={saving} onClick={() => void loadSettings()}>
                    다시 불러오기
                  </FormButton>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </main>
  )
}
