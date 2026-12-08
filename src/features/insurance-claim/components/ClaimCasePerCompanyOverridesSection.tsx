import { useCallback, useState } from 'react'
import { FormButton, FormInput, FormSelect } from '../../../components/form'
import {
  patchClaimCaseRequestOverrides,
  type ClaimCaseCommonData,
  type ClaimCaseRecord,
  type ClaimCaseRequestSummary,
  type ClaimRequestOverridesPatch,
} from '../api/claimCasesApi'
import { isClaimRequestLocked } from '../utils/claimCaseHelpers'

export type ClaimCasePerCompanyOverridesSectionProps = {
  token: string
  caseId: number
  commonData: ClaimCaseCommonData
  requests: ClaimCaseRequestSummary[]
  disabled: boolean
  onCaseUpdated: (next: ClaimCaseRecord) => void
}

type BeneficiaryMode = 'insured' | 'contractor' | 'custom'

type RequestOverrideDraft = {
  enabled: boolean
  accountType: string
  bankName: string
  accountNumber: string
  holderMode: string
  accountHolder: string
  beneficiaryMode: BeneficiaryMode
  beneficiaryName: string
}

function hasStoredOverrides(overrides: Record<string, unknown> | undefined): boolean {
  const o = overrides ?? {}
  return Object.keys(o).length > 0
}

function readBeneficiaryMode(
  common: ClaimCaseCommonData,
  overrides: Record<string, unknown>,
): BeneficiaryMode {
  const raw = (overrides?.beneficiary as { mode?: string } | undefined)?.mode
  if (raw === 'contractor' || raw === 'custom' || raw === 'insured') return raw
  return common.beneficiaryMode ?? 'insured'
}

function draftFromRequest(
  common: ClaimCaseCommonData,
  request: ClaimCaseRequestSummary,
): RequestOverrideDraft {
  const overrides = (request.companyOverrides ?? {}) as Record<string, unknown>
  const payment = { ...common.paymentData, ...((overrides.paymentData as Record<string, string>) ?? {}) }
  const beneficiaryOverride = (overrides.beneficiary as { mode?: string; name?: string }) ?? {}
  const mode = readBeneficiaryMode(common, overrides)
  return {
    enabled: hasStoredOverrides(overrides),
    accountType: payment.accountType ?? 'auto_debit',
    bankName: payment.bankName ?? '',
    accountNumber: payment.accountNumber ?? '',
    holderMode: payment.holderMode ?? 'insured',
    accountHolder: payment.accountHolder ?? '',
    beneficiaryMode: mode,
    beneficiaryName:
      mode === 'custom'
        ? beneficiaryOverride.name ?? common.beneficiary?.name ?? ''
        : '',
  }
}

export function buildRequestOverridesPatch(
  draft: RequestOverrideDraft,
): ClaimRequestOverridesPatch {
  return {
    beneficiary: {
      mode: draft.beneficiaryMode,
      ...(draft.beneficiaryMode === 'custom' ? { name: draft.beneficiaryName } : {}),
    },
    paymentData: {
      accountType: draft.accountType,
      bankName: draft.bankName,
      accountNumber: draft.accountNumber,
      holderMode: draft.holderMode,
      accountHolder: draft.accountHolder,
    },
  }
}

export function buildClearRequestOverridesPatch(): ClaimRequestOverridesPatch {
  return {
    beneficiary: null,
    paymentData: null,
    companySpecificFields: null,
  }
}

export default function ClaimCasePerCompanyOverridesSection({
  token,
  caseId,
  commonData,
  requests,
  disabled,
  onCaseUpdated,
}: ClaimCasePerCompanyOverridesSectionProps) {
  const [drafts, setDrafts] = useState<Record<number, RequestOverrideDraft>>(() => {
    const initial: Record<number, RequestOverrideDraft> = {}
    for (const request of requests) {
      initial[request.id] = draftFromRequest(commonData, request)
    }
    return initial
  })
  const [savingId, setSavingId] = useState<number | null>(null)
  const [error, setError] = useState('')

  const updateDraft = useCallback((requestId: number, patch: Partial<RequestOverrideDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [requestId]: { ...prev[requestId], ...patch },
    }))
  }, [])

  const persist = useCallback(
    async (requestId: number, body: ClaimRequestOverridesPatch) => {
      setSavingId(requestId)
      setError('')
      try {
        const { case: nextCase } = await patchClaimCaseRequestOverrides(token, caseId, requestId, body)
        onCaseUpdated(nextCase)
        const savedRequest = nextCase.requests.find((r) => r.id === requestId)
        if (savedRequest) {
          setDrafts((prev) => ({
            ...prev,
            [requestId]: draftFromRequest(commonData, savedRequest),
          }))
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '저장에 실패했습니다.')
      } finally {
        setSavingId(null)
      }
    },
    [token, caseId, commonData, onCaseUpdated],
  )

  if (!requests.length) {
    return <p className="claim-case-step__hint">보험회사를 먼저 선택해 주세요.</p>
  }

  return (
    <div className="claim-case-per-company-overrides">
      {requests.map((request) => {
        const locked = isClaimRequestLocked(request.status) || disabled
        const draft = drafts[request.id] ?? draftFromRequest(commonData, request)
        const showAccountFields = (draft.accountType ?? 'auto_debit') === 'normal'
        return (
          <article key={request.id} className="claim-case-per-company-overrides__card">
            <header className="claim-case-per-company-overrides__head">
              <strong>{request.companyName ?? `회사 #${request.insuranceCompanyId}`}</strong>
              {locked ? <span className="claim-case-step__hint">생성 완료 — 읽기 전용</span> : null}
            </header>
            <label className="insurance-claim-form__field claim-case-per-company-overrides__toggle">
              <input
                type="checkbox"
                checked={draft.enabled}
                disabled={locked}
                onChange={(e) => {
                  const enabled = e.target.checked
                  updateDraft(request.id, { enabled })
                  if (!enabled && !locked) {
                    void persist(request.id, buildClearRequestOverridesPatch())
                  }
                }}
              />
              <span>이 보험회사만 다르게</span>
            </label>
            {draft.enabled ? (
              <div className="claim-case-per-company-overrides__body">
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">수익자</span>
                  <FormSelect
                    value={draft.beneficiaryMode}
                    disabled={locked}
                    options={[
                      { value: 'insured', label: '피보험자와 동일' },
                      { value: 'contractor', label: '계약자와 동일' },
                      { value: 'custom', label: '직접 입력' },
                    ]}
                    onChange={(e) =>
                      updateDraft(request.id, {
                        beneficiaryMode: e.target.value as BeneficiaryMode,
                      })
                    }
                  />
                </label>
                {draft.beneficiaryMode === 'custom' ? (
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">수익자 이름</span>
                    <FormInput
                      value={draft.beneficiaryName}
                      disabled={locked}
                      onChange={(e) => updateDraft(request.id, { beneficiaryName: e.target.value })}
                    />
                  </label>
                ) : null}
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">계좌 입력</span>
                  <FormSelect
                    value={draft.accountType}
                    disabled={locked}
                    options={[
                      { value: 'auto_debit', label: '보험료 자동이체 계좌' },
                      { value: 'normal', label: '계좌 직접 입력' },
                    ]}
                    onChange={(e) => updateDraft(request.id, { accountType: e.target.value })}
                  />
                </label>
                {showAccountFields ? (
                  <div className="insurance-claim-form__grid claim-case-per-company-overrides__grid">
                    <label className="insurance-claim-form__field">
                      <span className="insurance-claim-form__label">은행명</span>
                      <FormInput
                        value={draft.bankName}
                        disabled={locked}
                        onChange={(e) => updateDraft(request.id, { bankName: e.target.value })}
                      />
                    </label>
                    <label className="insurance-claim-form__field">
                      <span className="insurance-claim-form__label">계좌번호</span>
                      <FormInput
                        value={draft.accountNumber}
                        disabled={locked}
                        onChange={(e) => updateDraft(request.id, { accountNumber: e.target.value })}
                      />
                    </label>
                    <label className="insurance-claim-form__field">
                      <span className="insurance-claim-form__label">예금주</span>
                      <FormSelect
                        value={draft.holderMode}
                        disabled={locked}
                        options={[
                          { value: 'insured', label: '피보험자와 동일' },
                          { value: 'contractor', label: '계약자와 동일' },
                          { value: 'beneficiary', label: '수익자와 동일' },
                          { value: 'custom', label: '직접 입력' },
                        ]}
                        onChange={(e) => updateDraft(request.id, { holderMode: e.target.value })}
                      />
                    </label>
                    <label className="insurance-claim-form__field">
                      <span className="insurance-claim-form__label">예금주 이름</span>
                      <FormInput
                        value={draft.accountHolder}
                        disabled={locked}
                        onChange={(e) => updateDraft(request.id, { accountHolder: e.target.value })}
                      />
                    </label>
                  </div>
                ) : null}
                {!locked ? (
                  <div className="claim-case-per-company-overrides__actions">
                    <FormButton
                      htmlType="button"
                      variant="primary"
                      disabled={savingId === request.id}
                      onClick={() => void persist(request.id, buildRequestOverridesPatch(draft))}
                    >
                      {savingId === request.id ? '저장 중…' : '이 회사만 저장'}
                    </FormButton>
                    <FormButton
                      htmlType="button"
                      variant="secondary"
                      disabled={savingId === request.id}
                      onClick={() => {
                        updateDraft(request.id, { ...draftFromRequest(commonData, request), enabled: false })
                        void persist(request.id, buildClearRequestOverridesPatch())
                      }}
                    >
                      공통값으로 되돌리기
                    </FormButton>
                  </div>
                ) : null}
              </div>
            ) : null}
          </article>
        )
      })}
      {error ? <p className="claim-case-step__error">{error}</p> : null}
    </div>
  )
}