import { useCallback, useMemo, useState } from 'react'
import { FormButton, FormInput, FormSelect } from '../../../../components/form'
import type { ClaimCaseCommonData } from '../../api/claimCasesApi'
import ClaimRequestPersonCustomerSearch from '../../components/ClaimRequestPersonCustomerSearch'
import ClaimTemplateFieldsSection from '../../components/ClaimTemplateFieldsSection'
import {
  applyTemplateFieldValue,
  filterTemplateFieldsForEntry,
  mergeTemplateFormState,
  prepareClaimTemplateFormFields,
  readTemplateFieldValue,
  type ClaimTemplateFieldSpec,
  type ClaimTemplateFormState,
} from '../../utils/claimTemplateFormFields'
import ClaimCasePerCompanyOverridesSection from '../../components/ClaimCasePerCompanyOverridesSection'
import {
  defaultGuardianFromCommon,
  estimateMaxCharsForTemplateField,
  isMinorInsuredFromSsn,
  longTextOverflowWarning,
  isTemplateFieldHiddenForClaimType,
  validateClaimInfoStepMinimal,
} from '../../utils/claimCaseHelpers'
import type { ClaimCaseRecord, ClaimCaseRequestSummary } from '../../api/claimCasesApi'

export type ClaimCaseInfoStepProps = {
  commonData: ClaimCaseCommonData
  templateFields: ClaimTemplateFieldSpec[]
  templateLoading: boolean
  disabled: boolean
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  saveError: string
  overflowFieldKey: string | null
  customerMatches: Array<{ id: number; name: string; phone?: string }>
  customerQuery: string
  onCustomerQueryChange: (value: string) => void
  onCustomerSearch: () => void
  onPickCustomerForRole: (role: 'contractor' | 'beneficiary' | 'holder', customerId: number) => void
  onChange: (next: ClaimCaseCommonData) => void
  onSaveNow: () => void
  onNext: () => void
  token?: string
  caseId?: number
  caseRequests?: ClaimCaseRequestSummary[]
  onCaseUpdated?: (next: ClaimCaseRecord) => void
}

function toTemplateForm(common: ClaimCaseCommonData): ClaimTemplateFormState {
  const person = (p: ClaimCaseCommonData['insured']) => ({
    name: p.name ?? '',
    ssn: p.ssn ?? '',
    phone: p.phone ?? '',
    address: p.address ?? '',
    job: p.job ?? '',
  })
  return {
    insured: person(common.insured),
    contractor: person(common.contractor),
    contractorSameAsInsured: common.contractorMode === 'same',
    claimData: { ...(common.claimData ?? {}) },
    paymentData: { ...(common.paymentData ?? {}) },
  }
}

function fromTemplateForm(prev: ClaimCaseCommonData, form: ClaimTemplateFormState): ClaimCaseCommonData {
  return {
    ...prev,
    insured: { ...prev.insured, ...form.insured },
    contractor: { ...prev.contractor, ...form.contractor },
    contractorMode: form.contractorSameAsInsured ? 'same' : 'different',
    claimData: form.claimData,
    paymentData: form.paymentData,
  }
}

const LONG_TEXT_KEYS = new Set(['accident_content', 'treatment_content', 'claim_description', 'accidentContent', 'treatmentContent'])

const CLAIM_TYPE_OPTIONS = [
  { value: 'disease', label: '질병' },
  { value: 'injury', label: '상해' },
  { value: 'traffic', label: '교통사고' },
] as const

function resolveClaimTypeValue(claimData: ClaimCaseCommonData['claimData']): string {
  return String(claimData?.claimType ?? claimData?.claim_type ?? '').trim() || 'disease'
}

export default function ClaimCaseInfoStep({
  commonData,
  templateFields,
  templateLoading,
  disabled,
  saveState,
  saveError,
  overflowFieldKey,
  customerMatches,
  customerQuery,
  onCustomerQueryChange,
  onCustomerSearch,
  onPickCustomerForRole,
  onChange,
  onSaveNow,
  onNext,
  token,
  caseId,
  caseRequests = [],
  onCaseUpdated,
}: ClaimCaseInfoStepProps) {
  const [extraRelationsOpen, setExtraRelationsOpen] = useState(false)
  const [companyOverridesOpen, setCompanyOverridesOpen] = useState(false)
  const [customerSearchRole, setCustomerSearchRole] = useState<'contractor' | 'beneficiary' | 'holder'>('contractor')

  const formState = useMemo(() => toTemplateForm(commonData), [commonData])
  const claimType = resolveClaimTypeValue(commonData.claimData)
  const entryFields = useMemo(
    () =>
      filterTemplateFieldsForEntry(
        prepareClaimTemplateFormFields(templateFields),
        formState.contractorSameAsInsured,
      ).filter((field) => !isTemplateFieldHiddenForClaimType(String(field.fieldKey ?? ''), claimType)),
    [templateFields, formState.contractorSameAsInsured, claimType],
  )

  const showGuardian = isMinorInsuredFromSsn(commonData.insured.ssn)
  const guardian = commonData.guardian ?? defaultGuardianFromCommon(commonData)

  const patchCommon = useCallback(
    (patch: Partial<ClaimCaseCommonData>) => onChange({ ...commonData, ...patch }),
    [commonData, onChange],
  )

  const handleTemplateFieldChange = (field: ClaimTemplateFieldSpec, value: string) => {
    const patch = applyTemplateFieldValue(field, value, formState)
    const nextForm = mergeTemplateFormState(formState, patch)
    onChange(fromTemplateForm(commonData, nextForm))
  }

  const readTemplateField = (field: ClaimTemplateFieldSpec) => readTemplateFieldValue(field, formState)

  const handleNext = () => {
    const err = validateClaimInfoStepMinimal(commonData)
    if (err) {
      return
    }
    onNext()
  }

  const validationError = validateClaimInfoStepMinimal(commonData)

  const longTextWarnings = useMemo(() => {
    const warnings: Record<string, string> = {}
    for (const field of entryFields) {
      const key = String(field.fieldKey ?? '')
      const claimKey = key.replace(/^claim_/, '')
      if (!LONG_TEXT_KEYS.has(claimKey) && field.fieldType !== 'textarea') continue
      const value = readTemplateFieldValue(field, formState)
      const max = estimateMaxCharsForTemplateField(field)
      const msg = longTextOverflowWarning(value, max)
      if (msg) warnings[key] = msg
    }
    return warnings
  }, [entryFields, formState])

  return (
    <section className="claim-case-step claim-case-step--info">
      <header className="claim-case-step__header">
        <h2>공통 청구 정보</h2>
        <p>선택한 모든 보험회사에 공통으로 적용됩니다. 고객 DB에는 저장하지 않습니다.</p>
      </header>

      <section className="insurance-claim-form__section">
        <h3>피보험자</h3>
        <div className="insurance-claim-form__grid">
          <label className="insurance-claim-form__field">
            <span className="insurance-claim-form__label">이름</span>
            <FormInput
              value={commonData.insured.name}
              disabled={disabled}
              onChange={(e) => patchCommon({ insured: { ...commonData.insured, name: e.target.value } })}
            />
          </label>
          <label className="insurance-claim-form__field">
            <span className="insurance-claim-form__label">주민등록번호</span>
            <FormInput
              format="residentNumber"
              value={commonData.insured.ssn}
              disabled={disabled}
              onChange={(e) => patchCommon({ insured: { ...commonData.insured, ssn: e.target.value } })}
            />
          </label>
          <label className="insurance-claim-form__field">
            <span className="insurance-claim-form__label">연락처</span>
            <FormInput
              format="phone"
              value={commonData.insured.phone}
              disabled={disabled}
              onChange={(e) => patchCommon({ insured: { ...commonData.insured, phone: e.target.value } })}
            />
          </label>
          <label className="insurance-claim-form__field">
            <span className="insurance-claim-form__label">주소</span>
            <FormInput
              value={commonData.insured.address ?? ''}
              disabled={disabled}
              onChange={(e) => patchCommon({ insured: { ...commonData.insured, address: e.target.value } })}
            />
          </label>
          <label className="insurance-claim-form__field">
            <span className="insurance-claim-form__label">직업</span>
            <FormInput
              value={commonData.insured.job ?? ''}
              disabled={disabled}
              onChange={(e) => patchCommon({ insured: { ...commonData.insured, job: e.target.value } })}
            />
          </label>
        </div>
      </section>

      <section className="insurance-claim-form__section">
        <h3>계약자</h3>
        <label className="insurance-claim-form__field">
          <span className="insurance-claim-form__label">계약자 구분</span>
          <FormSelect
          value={commonData.contractorMode}
          disabled={disabled}
          options={[
            { value: 'same', label: '피보험자와 동일' },
            { value: 'different', label: '피보험자와 다름' },
          ]}
          onChange={(e) =>
            patchCommon({
              contractorMode: e.target.value === 'different' ? 'different' : 'same',
            })
          }
        />
        </label>
        {commonData.contractorMode === 'different' ? (
          <>
            <ClaimRequestPersonCustomerSearch
              query={customerQuery}
              matches={customerSearchRole === 'contractor' ? customerMatches : []}
              onQueryChange={onCustomerQueryChange}
              onSearch={() => {
                setCustomerSearchRole('contractor')
                onCustomerSearch()
              }}
              onSelect={(id) => onPickCustomerForRole('contractor', id)}
            />
            <div className="insurance-claim-form__grid">
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">이름</span>
                <FormInput
                value={commonData.contractor.name}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({ contractor: { ...commonData.contractor, name: e.target.value } })
                }
              />
              </label>
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">주민등록번호</span>
                <FormInput
                format="residentNumber"
                value={commonData.contractor.ssn}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({ contractor: { ...commonData.contractor, ssn: e.target.value } })
                }
              />
              </label>
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">연락처</span>
                <FormInput
                format="phone"
                value={commonData.contractor.phone}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({ contractor: { ...commonData.contractor, phone: e.target.value } })
                }
              />
              </label>
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">피보험자와의 관계</span>
                <FormInput
                value={commonData.contractor.relationToInsured ?? ''}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({
                    contractor: { ...commonData.contractor, relationToInsured: e.target.value },
                  })
                }
              />
              </label>
            </div>
          </>
        ) : null}
      </section>

      {showGuardian ? (
        <section className="insurance-claim-form__section">
          <h3>법정대리인 (미성년 피보험자)</h3>
          <div className="insurance-claim-form__grid">
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">이름</span>
              <FormInput
                value={guardian.name}
                disabled={disabled}
                onChange={(e) => patchCommon({ guardian: { ...guardian, name: e.target.value } })}
              />
            </label>
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">주민등록번호</span>
              <FormInput
                format="residentNumber"
                value={guardian.ssn}
                disabled={disabled}
                onChange={(e) => patchCommon({ guardian: { ...guardian, ssn: e.target.value } })}
              />
            </label>
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">연락처</span>
              <FormInput
                format="phone"
                value={guardian.phone}
                disabled={disabled}
                onChange={(e) => patchCommon({ guardian: { ...guardian, phone: e.target.value } })}
              />
            </label>
          </div>
        </section>
      ) : null}

      <section className="insurance-claim-form__section">
        <h3>수익자</h3>
        <label className="insurance-claim-form__field">
          <span className="insurance-claim-form__label">수익자 구분</span>
          <FormSelect
            value={commonData.beneficiaryMode}
            disabled={disabled}
            options={[
              { value: 'insured', label: '피보험자와 동일' },
              { value: 'contractor', label: '계약자와 동일' },
              { value: 'custom', label: '별도 수익자 지정' },
            ]}
            onChange={(e) =>
              patchCommon({
                beneficiaryMode: e.target.value as ClaimCaseCommonData['beneficiaryMode'],
              })
            }
          />
        </label>
        {commonData.beneficiaryMode === 'custom' ? (
          <>
            <ClaimRequestPersonCustomerSearch
              query={customerQuery}
              matches={customerSearchRole === 'beneficiary' ? customerMatches : []}
              onQueryChange={onCustomerQueryChange}
              onSearch={() => {
                setCustomerSearchRole('beneficiary')
                onCustomerSearch()
              }}
              onSelect={(id) => onPickCustomerForRole('beneficiary', id)}
            />
            <div className="insurance-claim-form__grid">
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">이름</span>
                <FormInput
                  value={commonData.beneficiary.name}
                  disabled={disabled}
                  onChange={(e) =>
                    patchCommon({ beneficiary: { ...commonData.beneficiary, name: e.target.value } })
                  }
                />
              </label>
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">주민등록번호</span>
                <FormInput
                  format="residentNumber"
                  value={commonData.beneficiary.ssn}
                  disabled={disabled}
                  onChange={(e) =>
                    patchCommon({ beneficiary: { ...commonData.beneficiary, ssn: e.target.value } })
                  }
                />
              </label>
            </div>
          </>
        ) : null}
      </section>

      <button
        type="button"
        className="claim-case-info__expander"
        onClick={() => setExtraRelationsOpen((v) => !v)}
      >
        추가 관계인 {extraRelationsOpen ? '접기' : '펼치기'}
      </button>
      {extraRelationsOpen ? (
        <p className="claim-case-step__hint">청구인·법정대리인2·위임 대리인 입력은 후속 단계에서 확장됩니다.</p>
      ) : null}

      <section className="insurance-claim-form__section">
        <h3>사고·청구 정보</h3>
        <div className="insurance-claim-form__grid">
          <div className="insurance-claim-form__field claim-case-info__claim-type">
            <span className="insurance-claim-form__label" id="claim-case-info-claim-type-label">
              사고 유형
            </span>
            <div
              className="claim-case-info__claim-type-group"
              role="radiogroup"
              aria-labelledby="claim-case-info-claim-type-label"
            >
              {CLAIM_TYPE_OPTIONS.map((option) => {
                const selected = claimType === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={disabled}
                    className={
                      selected
                        ? 'claim-case-info__claim-type-btn claim-case-info__claim-type-btn--selected'
                        : 'claim-case-info__claim-type-btn'
                    }
                    onClick={() =>
                      patchCommon({
                        claimData: {
                          ...commonData.claimData,
                          claimType: option.value,
                          claim_type: option.value,
                        },
                      })
                    }
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        {overflowFieldKey ? (
          <p className="claim-case-step__error">PDF 텍스트가 양식을 초과했습니다. 해당 항목을 줄여 주세요.</p>
        ) : null}
        <ClaimTemplateFieldsSection
          fields={entryFields}
          loading={templateLoading}
          disabled={disabled}
          contractorSameAsInsured={formState.contractorSameAsInsured}
          onContractorSameAsInsuredChange={(same) =>
            onChange(
              fromTemplateForm(commonData, {
                ...formState,
                contractorSameAsInsured: same,
              }),
            )
          }
          getFieldValue={readTemplateField}
          onFieldChange={handleTemplateFieldChange}
          customerQuery={customerQuery}
          customerMatches={customerMatches}
          onCustomerQueryChange={onCustomerQueryChange}
          onCustomerSearch={onCustomerSearch}
          onCustomerSelect={(id) => onPickCustomerForRole('contractor', id)}
        />
        {Object.entries(longTextWarnings).map(([key, msg]) => (
          <p key={key} className="claim-case-step__warn">
            {msg}
          </p>
        ))}
      </section>

      <section className="insurance-claim-form__section">
        <h3>보험금 수령 계좌</h3>
        <label className="insurance-claim-form__field">
          <span className="insurance-claim-form__label">계좌 입력 방식</span>
          <FormSelect
            value={commonData.paymentData.accountType ?? 'auto_debit'}
            disabled={disabled}
            options={[
              { value: 'auto_debit', label: '보험료 자동이체 계좌' },
              { value: 'normal', label: '계좌 직접 입력' },
            ]}
            onChange={(e) =>
              patchCommon({
                paymentData: { ...commonData.paymentData, accountType: e.target.value },
              })
            }
          />
        </label>
        {(commonData.paymentData.accountType ?? 'auto_debit') === 'normal' ||
        commonData.paymentData.accountType === 'manual' ? (
          <div className="insurance-claim-form__grid">
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">은행명</span>
              <FormInput
                value={commonData.paymentData.bankName ?? ''}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({
                    paymentData: { ...commonData.paymentData, bankName: e.target.value },
                  })
                }
              />
            </label>
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">계좌번호</span>
              <FormInput
                value={commonData.paymentData.accountNumber ?? ''}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({
                    paymentData: { ...commonData.paymentData, accountNumber: e.target.value },
                  })
                }
              />
            </label>
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">예금주</span>
              <FormSelect
                value={commonData.paymentData.holderMode ?? 'insured'}
                disabled={disabled}
                options={[
                  { value: 'insured', label: '피보험자와 동일' },
                  { value: 'contractor', label: '계약자와 동일' },
                  { value: 'beneficiary', label: '수익자와 동일' },
                  { value: 'custom', label: '직접 입력' },
                ]}
                onChange={(e) =>
                  patchCommon({
                    paymentData: { ...commonData.paymentData, holderMode: e.target.value },
                  })
                }
              />
            </label>
            <label className="insurance-claim-form__field">
              <span className="insurance-claim-form__label">예금주 이름</span>
              <FormInput
                value={commonData.paymentData.accountHolder ?? ''}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({
                    paymentData: { ...commonData.paymentData, accountHolder: e.target.value },
                  })
                }
              />
            </label>
          </div>
        ) : null}
      </section>

      <button
        type="button"
        className="claim-case-info__expander"
        onClick={() => setCompanyOverridesOpen((v) => !v)}
      >
        보험회사별 다르게 입력 {companyOverridesOpen ? '접기' : '펼치기'}
      </button>
      {companyOverridesOpen && token && caseId != null && onCaseUpdated ? (
        <ClaimCasePerCompanyOverridesSection
          token={token}
          caseId={caseId}
          commonData={commonData}
          requests={caseRequests}
          disabled={disabled}
          onCaseUpdated={onCaseUpdated}
        />
      ) : null}
      {companyOverridesOpen && (!token || caseId == null || !onCaseUpdated) ? (
        <p className="claim-case-step__hint">회사별 override 저장을 사용하려면 청구 건을 불러온 뒤 다시 시도해 주세요.</p>
      ) : null}

      <div className="claim-case-step__save-row">
        <span className="claim-case-step__save-status">
          {saveState === 'saving' ? '저장 중…' : null}
          {saveState === 'saved' ? '임시 저장됨' : null}
          {saveState === 'error' ? saveError || '저장 실패' : null}
        </span>
        <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={onSaveNow}>
          임시저장
        </FormButton>
      </div>

      {validationError ? <p className="claim-case-step__error">{validationError}</p> : null}

      <footer className="claim-case-step__footer">
        <FormButton
          htmlType="button"
          variant="primary"
          disabled={disabled || Boolean(validationError)}
          onClick={handleNext}
        >
          다음
        </FormButton>
      </footer>
    </section>
  )
}