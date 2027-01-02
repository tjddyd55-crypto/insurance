import { useCallback, useMemo, useState } from 'react'
import { FormButton, FormInput, FormTextarea } from '../../../../components/form'
import type { ClaimCaseCommonData } from '../../api/claimCasesApi'
import ClaimRequestPersonCustomerSearch from '../../components/ClaimRequestPersonCustomerSearch'
import ClaimCasePerCompanyOverridesSection from '../../components/ClaimCasePerCompanyOverridesSection'
import {
  defaultGuardianFromCommon,
  isMinorInsuredFromSsn,
  validateClaimInfoStepMinimal,
} from '../../utils/claimCaseHelpers'
import type { ClaimCaseRecord, ClaimCaseRequestSummary } from '../../api/claimCasesApi'

export type ClaimCaseInfoStepProps = {
  commonData: ClaimCaseCommonData
  templateFields: unknown[]
  /** 선택 보험사 양식 전체 fieldKey — 별도 지정 입력란 표시 판단용 */
  templateFieldKeys?: string[]
  templateLoading: boolean
  disabled: boolean
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  saveError: string
  overflowFieldKey: string | null
  onSwap?: (copy: boolean) => void
  canReplace?: boolean
  insuredCustomerId?: number
  onPickCustomerForRole: (role: 'insured' | 'contractor' | 'beneficiary', customerId: number) => void
  onChange: (next: ClaimCaseCommonData) => void
  onSaveNow: () => void
  onNext: () => void
  token?: string
  caseId?: number
  caseRequests?: ClaimCaseRequestSummary[]
  onCaseUpdated?: (next: ClaimCaseRecord) => void
  variant?: 'wizard' | 'embedded'
}

const CLAIM_TYPE_OPTIONS = [
  { value: 'disease', label: '질병' },
  { value: 'injury', label: '상해' },
  { value: 'traffic', label: '교통사고' },
] as const

const CONTRACTOR_MODE_OPTIONS = [
  { value: 'same', label: '피보험자와 동일' },
  { value: 'different', label: '직접 입력' },
] as const

const BENEFICIARY_MODE_OPTIONS = [
  { value: 'insured', label: '피보험자와 동일' },
  { value: 'contractor', label: '계약자와 동일' },
  { value: 'custom', label: '별도 지정' },
] as const

const NOTIFY_TARGET_OPTIONS = [
  { value: 'insured', label: '피보험자' },
  { value: 'contractor', label: '계약자' },
  { value: 'planner', label: '설계사' },
  { value: 'other', label: '별도 지정' },
] as const

const ACCOUNT_TYPE_OPTIONS = [
  { value: 'auto_debit', label: '보험료 자동이체 계좌' },
  { value: 'normal', label: '계좌 직접 입력' },
] as const

const INPUT_MODE_OPTIONS = [
  { value: 'direct', label: '직접 입력' },
  { value: 'attachment', label: '자료 첨부' },
] as const

function resolveClaimTypeValue(claimData: ClaimCaseCommonData['claimData']): string {
  return String(claimData?.claimType ?? claimData?.claim_type ?? '').trim()
}

function resolveNotifyTarget(claimData: ClaimCaseCommonData['claimData']): string {
  const raw = String(claimData?.notifyTarget ?? claimData?.notify_target ?? '').trim()
  return raw || 'insured'
}

function readDescription(claimData: ClaimCaseCommonData['claimData']): string {
  return String(
    claimData?.description ?? claimData?.claimDescription ?? claimData?.claim_description ?? '',
  )
}

function readAccidentDatetime(claimData: ClaimCaseCommonData['claimData']): string {
  return String(
    claimData?.accidentDatetime ??
      claimData?.accident_datetime ??
      claimData?.claim_accident_datetime ??
      '',
  )
}

function hasTemplateFieldKey(templateFields: unknown[], fieldKey: string): boolean {
  if (!Array.isArray(templateFields)) return false
  return templateFields.some(
    (f) => f != null && typeof f === 'object' && String((f as { fieldKey?: string }).fieldKey ?? '') === fieldKey,
  )
}

function readNotifyName(claimData: ClaimCaseCommonData['claimData']): string {
  return String(claimData?.notifyName ?? claimData?.notify_name ?? '')
}

function readNotifyPhone(claimData: ClaimCaseCommonData['claimData']): string {
  return String(
    claimData?.notifyPhone ?? claimData?.notify_phone ?? claimData?.notify_extra_phone ?? '',
  )
}

function readAccidentPlace(claimData: ClaimCaseCommonData['claimData']): string {
  return String(
    claimData?.accidentPlace ?? claimData?.accident_place ?? claimData?.claim_accident_place ?? '',
  )
}

function readInputMode(
  claimData: ClaimCaseCommonData['claimData'],
  key: 'accidentPlaceInputMode' | 'descriptionInputMode',
): string {
  const snake =
    key === 'accidentPlaceInputMode' ? 'accident_place_input_mode' : 'description_input_mode'
  const raw = String(claimData?.[key] ?? claimData?.[snake] ?? 'direct').trim()
  return raw === 'attachment' ? 'attachment' : 'direct'
}

type HorizontalChoiceProps<T extends string> = {
  labelId: string
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  disabled: boolean
  onChange: (value: T) => void
}

function ClaimCaseHorizontalChoice<T extends string>({
  labelId,
  label,
  value,
  options,
  disabled,
  onChange,
}: HorizontalChoiceProps<T>) {
  return (
    <div className="insurance-claim-form__field claim-case-info__choice">
      <span className="insurance-claim-form__label" id={labelId}>
        {label}
      </span>
      <div
        className="claim-case-info__claim-type-group"
        role="radiogroup"
        aria-labelledby={labelId}
      >
        {options.map((option) => {
          const selected = value === option.value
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
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function ClaimCaseInfoStep({
  commonData,
  disabled,
  saveState,
  saveError,
  overflowFieldKey,
  templateFields,
  templateFieldKeys,
  insuredCustomerId,
  onSwap, canReplace,
  onPickCustomerForRole,
  onChange,
  onSaveNow,
  onNext,
  token,
  caseId,
  caseRequests = [],
  onCaseUpdated,
  variant = 'wizard',
}: ClaimCaseInfoStepProps) {
  const isEmbedded = variant === 'embedded'
  const [companyOverridesOpen, setCompanyOverridesOpen] = useState(false)
  const [insuredSearchOpen, setInsuredSearchOpen] = useState(false)

  const claimType = resolveClaimTypeValue(commonData.claimData)
  const notifyTarget = resolveNotifyTarget(commonData.claimData)
  const showAccidentWhen = claimType === 'injury' || claimType === 'traffic'
  const placeInputMode = readInputMode(commonData.claimData, 'accidentPlaceInputMode')
  const descriptionInputMode = readInputMode(commonData.claimData, 'descriptionInputMode')

  const showGuardian = isMinorInsuredFromSsn(commonData.insured.ssn)
  const guardian = commonData.guardian ?? defaultGuardianFromCommon(commonData)

  const patchCommon = useCallback(
    (patch: Partial<ClaimCaseCommonData>) => onChange({ ...commonData, ...patch }),
    [commonData, onChange],
  )

  const patchClaimData = useCallback(
    (patch: Record<string, string>) =>
      patchCommon({ claimData: { ...commonData.claimData, ...patch } }),
    [commonData.claimData, patchCommon],
  )

  const setClaimType = (nextType: string) => {
    patchClaimData({
      claimType: nextType,
      claim_type: nextType,
    })
  }

  const setDescription = (value: string) => {
    patchClaimData({
      description: value,
      claimDescription: value,
      claim_description: value,
    })
  }

  const setAccidentDatetime = (value: string) => {
    patchClaimData({
      accidentDatetime: value,
      accident_datetime: value,
      claim_accident_datetime: value,
    })
  }

  const setAccidentPlace = (value: string) => {
    patchClaimData({
      accidentPlace: value,
      accident_place: value,
      claim_accident_place: value,
    })
  }

  const handleNext = () => {
    const err = validateClaimInfoStepMinimal(commonData)
    if (err) {
      return
    }
    onNext()
  }

  const validationError = validateClaimInfoStepMinimal(commonData)

  const accountType = commonData.paymentData.accountType ?? 'auto_debit'
  const showManualAccount = accountType === 'normal' || accountType === 'manual'

  const notifyTargetUiValue = useMemo(() => {
    const raw = notifyTarget
    if (raw === 'other' || raw === 'planner') return raw
    if (raw === 'contractor' || raw === 'insured') return raw
    return 'insured'
  }, [notifyTarget])

  const hasFormKey = (key: string) =>
    (templateFieldKeys ?? []).includes(key) || hasTemplateFieldKey(templateFields, key)
  const notifyNeedsName = hasFormKey('claim_notify_name')
  // 별도 안내 대상 이름 칸이 있는 양식은 연락처도 함께 받는다(라이나 등 claim_notify_phone 사용).
  const notifyNeedsPhone =
    hasFormKey('claim_notify_extra_phone') || hasFormKey('claim_notify_phone') || notifyNeedsName
  const showNotifyOtherFields = notifyTargetUiValue === 'other' && (notifyNeedsName || notifyNeedsPhone)

  return (
    <section
      className={`claim-case-step claim-case-step--info${isEmbedded ? ' claim-case-step--embedded' : ''}`}
      id="claim-section-info"
    >
      {!isEmbedded ? (
        <header className="claim-case-step__header">
          <h2>공통 청구 정보</h2>
          <p>선택한 모든 보험회사에 공통으로 적용됩니다. 고객 DB에는 저장하지 않습니다.</p>
        </header>
      ) : null}

      <section className="insurance-claim-form__section">
        <div style={{display:'flex', alignItems:'center', gap:8, flexWrap:'wrap'}}>
          <h3>피보험자</h3>
          {onSwap && commonData.contractorMode === 'different' ? <>
            {canReplace ? <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={() => onSwap(false)}>⇅ 계약자와 교체</FormButton> : null}
            {caseId ? <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={() => onSwap(true)}>교체하여 새 청구로 저장</FormButton> : null}
          </> : null}
        </div>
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
          <label className="insurance-claim-form__field insurance-claim-form__field--full">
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
        <button
          type="button"
          className="claim-case-info__insured-change-toggle"
          disabled={disabled}
          onClick={() => setInsuredSearchOpen((v) => !v)}
        >
          {insuredSearchOpen ? '변경 취소' : '다른 고객으로 변경'}
        </button>
        {insuredSearchOpen ? (
          <ClaimRequestPersonCustomerSearch
            token={token}
            insuredCustomerId={insuredCustomerId}
            excludeCustomerIds={[]}
            compact
            placeholder="다른 피보험자 검색"
            onSelect={(id) => {
              onPickCustomerForRole('insured', id)
              setInsuredSearchOpen(false)
            }}
          />
        ) : null}
      </section>

      <section className="insurance-claim-form__section">
        <h3>계약자</h3>
        <ClaimCaseHorizontalChoice
          labelId="claim-case-contractor-mode"
          label="계약자 구분"
          value={commonData.contractorMode}
          options={CONTRACTOR_MODE_OPTIONS}
          disabled={disabled}
          onChange={(mode) => patchCommon({ contractorMode: mode })}
        />
        {commonData.contractorMode === 'different' ? (
          <>
            <ClaimRequestPersonCustomerSearch
              token={token}
              insuredCustomerId={insuredCustomerId}
              showLinkedLoadButton
              onSelect={(id) => onPickCustomerForRole('contractor', id)}
            />
            <div className="insurance-claim-form__grid">
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">이름</span>
                <FormInput
                  value={commonData.contractor.name}
                  disabled={disabled}
                  onChange={(e) =>
                    patchCommon({ contractor: { ...commonData.contractor, customerId: undefined, name: e.target.value } })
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
                    patchCommon({ contractor: { ...commonData.contractor, customerId: undefined, ssn: e.target.value } })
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

      <section className="insurance-claim-form__section">
        <h3>수익자</h3>
        <ClaimCaseHorizontalChoice
          labelId="claim-case-beneficiary-mode"
          label="수익자 구분"
          value={commonData.beneficiaryMode}
          options={BENEFICIARY_MODE_OPTIONS}
          disabled={disabled}
          onChange={(mode) => patchCommon({ beneficiaryMode: mode })}
        />
        {commonData.beneficiaryMode === 'custom' ? (
          <>
            <ClaimRequestPersonCustomerSearch
              token={token}
              insuredCustomerId={insuredCustomerId}
              showLinkedLoadButton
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
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">연락처</span>
                <FormInput
                  format="phone"
                  value={commonData.beneficiary.phone}
                  disabled={disabled}
                  onChange={(e) =>
                    patchCommon({ beneficiary: { ...commonData.beneficiary, phone: e.target.value } })
                  }
                />
              </label>
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">피보험자와의 관계</span>
                <FormInput
                  value={commonData.beneficiary.relationToInsured ?? ''}
                  disabled={disabled}
                  onChange={(e) =>
                    patchCommon({
                      beneficiary: { ...commonData.beneficiary, relationToInsured: e.target.value },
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
        <h3>보상안내 받으실 분</h3>
        <ClaimCaseHorizontalChoice
          labelId="claim-case-notify-target"
          label="안내 대상"
          value={notifyTargetUiValue as (typeof NOTIFY_TARGET_OPTIONS)[number]['value']}
          options={NOTIFY_TARGET_OPTIONS}
          disabled={disabled}
          onChange={(target) =>
            patchClaimData({ notifyTarget: target, notify_target: target })
          }
        />
        {showNotifyOtherFields ? (
          <div className="insurance-claim-form__grid claim-case-info__notify-other">
            {notifyNeedsName ? (
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">이름</span>
                <FormInput
                  value={readNotifyName(commonData.claimData)}
                  disabled={disabled}
                  onChange={(e) =>
                    patchClaimData({
                      notifyName: e.target.value,
                      notify_name: e.target.value,
                    })
                  }
                />
              </label>
            ) : null}
            {notifyNeedsPhone ? (
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">연락처</span>
                <FormInput
                  format="phone"
                  value={readNotifyPhone(commonData.claimData)}
                  disabled={disabled}
                  onChange={(e) =>
                    patchClaimData({
                      notifyPhone: e.target.value,
                      notify_phone: e.target.value,
                      notify_extra_phone: e.target.value,
                    })
                  }
                />
              </label>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="insurance-claim-form__section">
        <h3>사고정보</h3>
        <div className="claim-case-info__accident-stack">
          <div className="insurance-claim-form__field claim-case-info__choice">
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
                    onClick={() => setClaimType(option.value)}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          {showAccidentWhen ? (
            <>
              <AccidentDatetimeField
                disabled={disabled}
                value={readAccidentDatetime(commonData.claimData)}
                onChange={setAccidentDatetime}
              />
              <AccidentPlaceField
                placeInputMode={placeInputMode}
                disabled={disabled}
                place={readAccidentPlace(commonData.claimData)}
                onPlaceChange={setAccidentPlace}
                onModeChange={(mode) =>
                  patchClaimData({
                    accidentPlaceInputMode: mode,
                    accident_place_input_mode: mode,
                  })
                }
              />
            </>
          ) : null}

          <DescriptionFieldBlock
            showAccidentWhen={showAccidentWhen}
            descriptionInputMode={descriptionInputMode}
            disabled={disabled}
            description={readDescription(commonData.claimData)}
            onDescriptionChange={setDescription}
            onModeChange={(mode) =>
              patchClaimData({
                descriptionInputMode: mode,
                description_input_mode: mode,
              })
            }
          />
        </div>
        {overflowFieldKey ? (
          <p className="claim-case-step__error">PDF 텍스트가 양식을 초과했습니다. 해당 항목을 줄여 주세요.</p>
        ) : null}
      </section>

      <section className="insurance-claim-form__section">
        <h3>보험금 수령계좌</h3>
        <ClaimCaseHorizontalChoice
          labelId="claim-case-account-type"
          label="계좌 입력 방식"
          value={(accountType === 'manual' ? 'normal' : accountType) as 'auto_debit' | 'normal'}
          options={ACCOUNT_TYPE_OPTIONS}
          disabled={disabled}
          onChange={(mode) =>
            patchCommon({
              paymentData: {
                ...commonData.paymentData,
                accountType: mode,
                ...(mode === 'normal' ? { holderMode: 'custom' } : {}),
              },
            })
          }
        />
        {showManualAccount ? (
          <div className="insurance-claim-form__grid claim-case-info__account-manual">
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
              <FormInput
                value={commonData.paymentData.accountHolder ?? ''}
                disabled={disabled}
                onChange={(e) =>
                  patchCommon({
                    paymentData: {
                      ...commonData.paymentData,
                      accountHolder: e.target.value,
                      holderMode: 'custom',
                    },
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

        {!isEmbedded ? <div className="claim-case-step__save-row">
          <span className="claim-case-step__save-status">
            {saveState === 'saving' ? '저장 중…' : null}
            {saveState === 'saved' ? '임시 저장됨' : null}
            {saveState === 'error' ? saveError || '저장 실패' : null}
          </span>
          <FormButton htmlType="button" variant="secondary" disabled={disabled} onClick={onSaveNow}>
            임시저장
          </FormButton>
        </div> : null}

      {validationError ? <p className="claim-case-step__error">{validationError}</p> : null}

      {!isEmbedded ? (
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
      ) : null}
    </section>
  )
}

type AccidentDatetimeFieldProps = {
  disabled: boolean
  value: string
  onChange: (value: string) => void
}

function AccidentDatetimeField({ disabled, value, onChange }: AccidentDatetimeFieldProps) {
  return (
    <label className="insurance-claim-form__field claim-case-info__accident-datetime">
      <span className="insurance-claim-form__label">사고일시</span>
      <FormInput
        type="datetime-local"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

type AccidentPlaceFieldProps = {
  placeInputMode: string
  disabled: boolean
  place: string
  onPlaceChange: (value: string) => void
  onModeChange: (mode: string) => void
}

function AccidentPlaceField({
  placeInputMode,
  disabled,
  place,
  onPlaceChange,
  onModeChange,
}: AccidentPlaceFieldProps) {
  return (
    <div className="claim-case-info__accident-block">
      <span className="insurance-claim-form__label">사고장소</span>
      <ClaimCaseHorizontalChoice
        labelId="claim-case-place-input-mode"
        label="입력 방식"
        value={placeInputMode as 'direct' | 'attachment'}
        options={INPUT_MODE_OPTIONS}
        disabled={disabled}
        onChange={onModeChange}
      />
      {placeInputMode === 'direct' ? (
        <FormInput
          className="claim-case-info__place-input"
          value={place}
          disabled={disabled}
          onChange={(e) => onPlaceChange(e.target.value)}
        />
      ) : (
        <p className="claim-case-step__hint claim-case-info__attachment-hint">
          첨부 단계에서 자료를 첨부해 주세요.
        </p>
      )}
    </div>
  )
}

type DescriptionFieldBlockProps = {
  showAccidentWhen: boolean
  descriptionInputMode: string
  disabled: boolean
  description: string
  onDescriptionChange: (value: string) => void
  onModeChange: (mode: string) => void
}

function DescriptionFieldBlock({
  showAccidentWhen,
  descriptionInputMode,
  disabled,
  description,
  onDescriptionChange,
  onModeChange,
}: DescriptionFieldBlockProps) {
  const label = showAccidentWhen ? '사고경위 및 치료내용' : '사고경위 및 치료내용'
  const placeholder = showAccidentWhen
    ? '예: 넘어져 다쳐 병원에서 치료 등'
    : '예: 허리 통증으로 병원 방문 및 치료 등'

  return (
    <div className="claim-case-info__accident-block insurance-claim-form__field insurance-claim-form__field--full">
      <span className="insurance-claim-form__label">{label}</span>
      <ClaimCaseHorizontalChoice
        labelId="claim-case-description-input-mode"
        label="입력 방식"
        value={descriptionInputMode as 'direct' | 'attachment'}
        options={INPUT_MODE_OPTIONS}
        disabled={disabled}
        onChange={onModeChange}
      />
      {descriptionInputMode === 'direct' ? (
        <FormTextarea
          className="claim-case-info__description-textarea"
          value={description}
          disabled={disabled}
          placeholder={placeholder}
          rows={4}
          onChange={(e) => onDescriptionChange(e.target.value)}
        />
      ) : (
        <p className="claim-case-step__hint">첨부 단계에서 자료를 첨부해 주세요.</p>
      )}
    </div>
  )
}