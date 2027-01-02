import { useCallback, useEffect, useMemo, useState } from 'react'
import { FormButton, FormInput, FormTextarea } from '../../../../components/form'
import type { ClaimCaseCommonData, ClaimCasePerson } from '../../api/claimCasesApi'
import ClaimRequestPersonCustomerSearch from '../../components/ClaimRequestPersonCustomerSearch'
import ClaimCasePerCompanyOverridesSection from '../../components/ClaimCasePerCompanyOverridesSection'
import {
  type ClaimIdentityTypeKey,
  type ClaimNotifyChannelKey,
  claimIdentityDetailsClearPatch,
  defaultGuardianFromCommon,
  getGuardian2SectionSpec,
  getIdentitySectionSpec,
  getNotifyChannelSectionSpec,
  isMinorInsuredFromPerson,
  isSamePersonIdentity,
  readNotifyChannelsFromClaimData,
  serializeNotifyChannels,
  shouldApplyDefaultNotifyChannels,
  type NotifyChannelDefaultContext,
  type SelectedCompanyFieldSummary,
  validateClaimInfoStepMinimal,
} from '../../utils/claimCaseHelpers'
import type { ClaimCaseRecord, ClaimCaseRequestSummary } from '../../api/claimCasesApi'

export type ClaimCaseInfoStepProps = {
  commonData: ClaimCaseCommonData
  templateFields: unknown[]
  /** 선택 보험사 양식 전체 fieldKey — 별도 지정 입력란 표시 판단용 */
  templateFieldKeys?: string[]
  selectedCompanyFieldSummaries?: SelectedCompanyFieldSummary[]
  templateLoading: boolean
  disabled: boolean
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  saveError: string
  overflowFieldKey: string | null
  onSwap?: (copy: boolean) => void
  canReplace?: boolean
  insuredCustomerId?: number
  onPickCustomerForRole: (
    role: 'insured' | 'contractor' | 'beneficiary' | 'guardian',
    customerId: number,
  ) => void
  onChange: (next: ClaimCaseCommonData) => void
  onSaveNow: () => void
  onNext: () => void
  token?: string
  caseId?: number
  caseRequests?: ClaimCaseRequestSummary[]
  onCaseUpdated?: (next: ClaimCaseRecord) => void
  notifyDefaultContext?: NotifyChannelDefaultContext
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

const IDENTITY_TYPE_LABELS: Record<ClaimIdentityTypeKey, string> = {
  resident_id: '주민등록증',
  driver_license: '운전면허증',
  alien_card: '외국인등록증',
  domestic_residence: '국내거소신고증',
}

const NOTIFY_CHANNEL_LABELS: Record<ClaimNotifyChannelKey, string> = {
  sms: '문자(SMS)',
  phone: '전화',
  mail: '우편',
  email: '이메일',
  fax: '팩스',
}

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

function readClaimDataString(claimData: ClaimCaseCommonData['claimData'], ...keys: string[]): string {
  for (const key of keys) {
    const raw = String(claimData?.[key] ?? '').trim()
    if (raw) return raw
  }
  return ''
}

function readIdentityType(claimData: ClaimCaseCommonData['claimData']): ClaimIdentityTypeKey | '' {
  const raw = readClaimDataString(claimData, 'identityType', 'identity_type')
  if (
    raw === 'resident_id' ||
    raw === 'driver_license' ||
    raw === 'alien_card' ||
    raw === 'domestic_residence'
  ) {
    return raw
  }
  return ''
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
  selectedCompanyFieldSummaries,
  templateLoading,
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
  notifyDefaultContext,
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

  const showGuardian = isMinorInsuredFromPerson(commonData.insured)
  const guardianMode = commonData.guardianMode ?? 'contractor'
  const customGuardian = commonData.guardian ?? defaultGuardianFromCommon(commonData)

  const resetGuardianConfirmationPatch = {
    guardianConfirmedAsContractor: false as const,
  }

  const contractorDistinctFromInsured =
    commonData.contractorMode === 'different' &&
    Boolean(commonData.contractor.name.trim()) &&
    !isSamePersonIdentity(commonData.contractor, commonData.insured)

  const showContractorAsGuardianConfirm = showGuardian && contractorDistinctFromInsured
  const showGuardianGuidance =
    showGuardian &&
    !showContractorAsGuardianConfirm &&
    guardianMode !== 'custom'

  const effectiveFieldSummaries = useMemo((): SelectedCompanyFieldSummary[] => {
    if (selectedCompanyFieldSummaries && selectedCompanyFieldSummaries.length > 0) {
      return selectedCompanyFieldSummaries
    }
    const keys = (templateFieldKeys ?? []).filter(Boolean)
    if (keys.length === 0) return []
    return [{ companyId: 0, companyName: '', fieldKeys: keys }]
  }, [selectedCompanyFieldSummaries, templateFieldKeys])

  const resolvedNotifyDefaultContext = useMemo((): NotifyChannelDefaultContext | undefined => {
    if (notifyDefaultContext) return notifyDefaultContext
    if (caseRequests.length === 0) return undefined
    return { requests: caseRequests }
  }, [notifyDefaultContext, caseRequests])

  const identitySpec = useMemo(
    () => getIdentitySectionSpec(effectiveFieldSummaries),
    [effectiveFieldSummaries],
  )
  const guardian2Spec = useMemo(
    () => getGuardian2SectionSpec(effectiveFieldSummaries),
    [effectiveFieldSummaries],
  )
  const notifyChannelSpec = useMemo(
    () => getNotifyChannelSectionSpec(effectiveFieldSummaries),
    [effectiveFieldSummaries],
  )

  const identityType = readIdentityType(commonData.claimData)
  const selectedNotifyChannels = readNotifyChannelsFromClaimData(commonData.claimData)

  const patchCommon = useCallback(
    (patch: Partial<ClaimCaseCommonData>) => onChange({ ...commonData, ...patch }),
    [commonData, onChange],
  )

  const patchClaimData = useCallback(
    (patch: Record<string, string>) =>
      patchCommon({ claimData: { ...commonData.claimData, ...patch } }),
    [commonData.claimData, patchCommon],
  )

  useEffect(() => {
    if (disabled || templateLoading) return
    if (
      !shouldApplyDefaultNotifyChannels(
        commonData,
        effectiveFieldSummaries,
        resolvedNotifyDefaultContext,
      )
    ) {
      return
    }
    const serialized = serializeNotifyChannels(['sms'])
    patchClaimData({ notifyChannels: serialized, notify_channels: serialized })
  }, [
    disabled,
    templateLoading,
    effectiveFieldSummaries,
    resolvedNotifyDefaultContext,
    commonData,
    patchClaimData,
  ])

  const patchGuardian2 = useCallback(
    (patch: Partial<ClaimCasePerson>) => {
      const base = commonData.guardian2 ?? { name: '', ssn: '', phone: '' }
      const next = { ...base, ...patch }
      if (
        !String(next.name ?? '').trim() &&
        !String(next.ssn ?? '').trim() &&
        !String(next.phone ?? '').trim()
      ) {
        patchCommon({ guardian2: null })
        return
      }
      patchCommon({ guardian2: next })
    },
    [commonData.guardian2, patchCommon],
  )

  const setIdentityType = (next: ClaimIdentityTypeKey | '') => {
    if (!next) {
      patchClaimData(claimIdentityDetailsClearPatch())
      return
    }
    patchClaimData({
      identityType: next,
      identity_type: next,
    })
  }

  const toggleNotifyChannel = (channel: ClaimNotifyChannelKey) => {
    const current = readNotifyChannelsFromClaimData(commonData.claimData)
    const next = current.includes(channel)
      ? current.filter((c) => c !== channel)
      : [...current, channel]
    const serialized = serializeNotifyChannels(next)
    patchClaimData({ notifyChannels: serialized, notify_channels: serialized })
  }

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
          onChange={(mode) =>
            patchCommon({
              contractorMode: mode,
              ...resetGuardianConfirmationPatch,
              ...(mode === 'same' ? { guardianMode: 'contractor', guardian: null } : {}),
            })
          }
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
                    patchCommon({
                      contractor: { ...commonData.contractor, customerId: undefined, name: e.target.value },
                      ...resetGuardianConfirmationPatch,
                    })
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
                    patchCommon({
                      contractor: { ...commonData.contractor, customerId: undefined, ssn: e.target.value },
                      ...resetGuardianConfirmationPatch,
                    })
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
                    patchCommon({
                      contractor: { ...commonData.contractor, phone: e.target.value },
                      ...resetGuardianConfirmationPatch,
                    })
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
                      ...resetGuardianConfirmationPatch,
                    })
                  }
                />
              </label>
            </div>
          </>
        ) : null}

        {showGuardian ? (
          <div className="claim-case-info__guardian-block">
            <h4 className="claim-case-info__guardian-block-title">법정대리인 확인</h4>
            {showContractorAsGuardianConfirm ? (
              <button
                type="button"
                className={
                  commonData.guardianConfirmedAsContractor
                    ? 'claim-case-info__guardian-confirm claim-case-info__guardian-confirm--selected'
                    : 'claim-case-info__guardian-confirm'
                }
                disabled={disabled}
                onClick={() =>
                  patchCommon({
                    guardianMode: 'contractor',
                    guardian: null,
                    guardianConfirmedAsContractor: !commonData.guardianConfirmedAsContractor,
                  })
                }
              >
                계약자({commonData.contractor.name})가 법정대리인임을 확인하며, 계약자·법정대리인 서명을 한
                번의 서명으로 진행하는 데 동의합니다.
              </button>
            ) : null}
            {showGuardianGuidance ? (
              <p className="claim-case-step__hint">
                미성년 피보험자입니다. 계약자를 &apos;직접 입력&apos;으로 변경해 법정대리인(부모 등)을
                선택하거나, 아래에서 법정대리인을 별도 입력해 주세요.
              </p>
            ) : null}
            <FormButton
              htmlType="button"
              size="sm"
              variant="secondary"
              className="claim-case-info__guardian-custom-toggle"
              disabled={disabled}
              onClick={() => {
                const nextCustom = guardianMode !== 'custom'
                patchCommon({
                  guardianMode: nextCustom ? 'custom' : 'contractor',
                  guardianConfirmedAsContractor: false,
                  guardian: nextCustom
                    ? commonData.guardian ?? { name: '', ssn: '', phone: '', relationToInsured: '' }
                    : null,
                })
              }}
            >
              {guardianMode === 'custom'
                ? '계약자 법정대리인 확인으로 돌아가기'
                : '법정대리인이 계약자와 다른 경우 별도 입력'}
            </FormButton>
            {guardianMode === 'custom' ? (
              <>
                <ClaimRequestPersonCustomerSearch
                  token={token}
                  insuredCustomerId={insuredCustomerId}
                  showLinkedLoadButton
                  onSelect={(id) => onPickCustomerForRole('guardian', id)}
                />
                <div className="insurance-claim-form__grid">
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">이름</span>
                    <FormInput
                      value={customGuardian.name}
                      disabled={disabled}
                      onChange={(e) =>
                        patchCommon({
                          guardianMode: 'custom',
                          guardian: { ...customGuardian, name: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">주민등록번호</span>
                    <FormInput
                      format="residentNumber"
                      value={customGuardian.ssn}
                      disabled={disabled}
                      onChange={(e) =>
                        patchCommon({
                          guardianMode: 'custom',
                          guardian: { ...customGuardian, ssn: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">연락처</span>
                    <FormInput
                      format="phone"
                      value={customGuardian.phone}
                      disabled={disabled}
                      onChange={(e) =>
                        patchCommon({
                          guardianMode: 'custom',
                          guardian: { ...customGuardian, phone: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">피보험자와의 관계</span>
                    <FormInput
                      value={customGuardian.relationToInsured ?? ''}
                      disabled={disabled}
                      onChange={(e) =>
                        patchCommon({
                          guardianMode: 'custom',
                          guardian: { ...customGuardian, relationToInsured: e.target.value },
                        })
                      }
                    />
                  </label>
                </div>
              </>
            ) : null}
            {guardian2Spec.visible ? (
              <div className="claim-case-info__subsection">
                <h4 className="claim-case-info__subsection-title">법정대리인 2 (공동친권자/모, 선택)</h4>
                {guardian2Spec.companyNames.length > 0 ? (
                  <p className="claim-case-step__hint">
                    적용 보험사: {guardian2Spec.companyNames.join(', ')}
                  </p>
                ) : null}
                <div className="insurance-claim-form__grid">
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">이름</span>
                    <FormInput
                      value={commonData.guardian2?.name ?? ''}
                      disabled={disabled}
                      onChange={(e) => patchGuardian2({ name: e.target.value })}
                    />
                  </label>
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">주민등록번호</span>
                    <FormInput
                      format="residentNumber"
                      value={commonData.guardian2?.ssn ?? ''}
                      disabled={disabled}
                      onChange={(e) => patchGuardian2({ ssn: e.target.value })}
                    />
                  </label>
                  <label className="insurance-claim-form__field">
                    <span className="insurance-claim-form__label">연락처</span>
                    <FormInput
                      format="phone"
                      value={commonData.guardian2?.phone ?? ''}
                      disabled={disabled}
                      onChange={(e) => patchGuardian2({ phone: e.target.value })}
                    />
                  </label>
                </div>
              </div>
            ) : null}
          </div>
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

      {identitySpec.visible ? (
        <section className="insurance-claim-form__section">
          <h3>신분증(신원확인증) 정보</h3>
          {identitySpec.companyNames.length > 0 ? (
            <p className="claim-case-step__hint">
              적용 보험사: {identitySpec.companyNames.join(', ')} · 신분증 사본 첨부 시 생략 가능
            </p>
          ) : (
            <p className="claim-case-step__hint">신분증 사본 첨부 시 생략 가능</p>
          )}
          <ClaimCaseHorizontalChoice
            labelId="claim-case-identity-type"
            label="신분증 종류"
            value={(identityType || 'none') as 'none' | ClaimIdentityTypeKey}
            options={[
              { value: 'none' as const, label: '선택 안 함' },
              ...identitySpec.supportedTypes.map((typeKey) => ({
                value: typeKey,
                label: IDENTITY_TYPE_LABELS[typeKey],
              })),
            ]}
            disabled={disabled}
            onChange={(value) => setIdentityType(value === 'none' ? '' : value)}
          />
          {identityType === 'resident_id' ? (
            <div className="insurance-claim-form__grid">
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">발급일자</span>
                <FormInput
                  placeholder="2020-01-15"
                  value={readClaimDataString(
                    commonData.claimData,
                    'identityIssueDate',
                    'identity_issue_date',
                    'claim_resident_id_issue_date',
                  )}
                  disabled={disabled}
                  onChange={(e) =>
                    patchClaimData({
                      identityIssueDate: e.target.value,
                      identity_issue_date: e.target.value,
                    })
                  }
                />
              </label>
              {identitySpec.needsIssuer ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급기관명</span>
                  <FormInput
                    value={readClaimDataString(commonData.claimData, 'identityIssuer', 'identity_issuer')}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssuer: e.target.value,
                        identity_issuer: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
            </div>
          ) : null}
          {identityType === 'driver_license' ? (
            <div className="insurance-claim-form__grid">
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">운전면허번호</span>
                <FormInput
                  value={readClaimDataString(
                    commonData.claimData,
                    'driverLicenseNumber',
                    'driver_license_number',
                  )}
                  disabled={disabled}
                  onChange={(e) =>
                    patchClaimData({
                      driverLicenseNumber: e.target.value,
                      driver_license_number: e.target.value,
                    })
                  }
                />
              </label>
              {identitySpec.needsDriverSerial ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">암호일련번호</span>
                  <FormInput
                    value={readClaimDataString(
                      commonData.claimData,
                      'driverLicenseSerial',
                      'driver_license_serial',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        driverLicenseSerial: e.target.value,
                        driver_license_serial: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsDriverIssueDate ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급일자</span>
                  <FormInput
                    placeholder="2020-01-15"
                    value={readClaimDataString(
                      commonData.claimData,
                      'identityIssueDate',
                      'identity_issue_date',
                      'claim_driver_license_issue_date',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssueDate: e.target.value,
                        identity_issue_date: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsIssuer ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급기관명</span>
                  <FormInput
                    value={readClaimDataString(commonData.claimData, 'identityIssuer', 'identity_issuer')}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssuer: e.target.value,
                        identity_issuer: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
            </div>
          ) : null}
          {identityType === 'alien_card' ? (
            <div className="insurance-claim-form__grid">
              {identitySpec.needsAlienNumber ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">외국인등록번호</span>
                  <FormInput
                    value={readClaimDataString(
                      commonData.claimData,
                      'alienCardNumber',
                      'alien_card_number',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        alienCardNumber: e.target.value,
                        alien_card_number: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsAlienSerial ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">일련번호</span>
                  <FormInput
                    value={readClaimDataString(
                      commonData.claimData,
                      'alienCardSerial',
                      'alien_card_serial',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        alienCardSerial: e.target.value,
                        alien_card_serial: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsAlienIssueDate ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급일자</span>
                  <FormInput
                    placeholder="2020-01-15"
                    value={readClaimDataString(
                      commonData.claimData,
                      'identityIssueDate',
                      'identity_issue_date',
                      'claim_alien_card_issue_date',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssueDate: e.target.value,
                        identity_issue_date: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsIssuer ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급기관명</span>
                  <FormInput
                    value={readClaimDataString(commonData.claimData, 'identityIssuer', 'identity_issuer')}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssuer: e.target.value,
                        identity_issuer: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
            </div>
          ) : null}
          {identityType === 'domestic_residence' ? (
            <div className="insurance-claim-form__grid">
              {identitySpec.needsDomesticNumber ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">국내거소신고번호</span>
                  <FormInput
                    value={readClaimDataString(
                      commonData.claimData,
                      'domesticResidenceNumber',
                      'domestic_residence_number',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        domesticResidenceNumber: e.target.value,
                        domestic_residence_number: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsDomesticIssueDate ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급일자</span>
                  <FormInput
                    placeholder="2020-01-15"
                    value={readClaimDataString(
                      commonData.claimData,
                      'identityIssueDate',
                      'identity_issue_date',
                    )}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssueDate: e.target.value,
                        identity_issue_date: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
              {identitySpec.needsIssuer ? (
                <label className="insurance-claim-form__field">
                  <span className="insurance-claim-form__label">발급기관명</span>
                  <FormInput
                    value={readClaimDataString(commonData.claimData, 'identityIssuer', 'identity_issuer')}
                    disabled={disabled}
                    onChange={(e) =>
                      patchClaimData({
                        identityIssuer: e.target.value,
                        identity_issuer: e.target.value,
                      })
                    }
                  />
                </label>
              ) : null}
            </div>
          ) : null}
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
        {notifyChannelSpec.visible ? (
          <div className="claim-case-info__notify-channels">
            <span className="insurance-claim-form__label">안내 방법 (복수 선택 가능)</span>
            {notifyChannelSpec.companyNames.length > 0 ? (
              <p className="claim-case-step__hint">
                적용 보험사: {notifyChannelSpec.companyNames.join(', ')}
              </p>
            ) : null}
            <div className="claim-case-info__claim-type-group" role="group" aria-label="안내 방법">
              {notifyChannelSpec.channels.map((channel) => {
                const selected = selectedNotifyChannels.includes(channel)
                return (
                  <button
                    key={channel}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    className={
                      selected
                        ? 'claim-case-info__claim-type-btn claim-case-info__claim-type-btn--selected'
                        : 'claim-case-info__claim-type-btn'
                    }
                    onClick={() => toggleNotifyChannel(channel)}
                  >
                    {NOTIFY_CHANNEL_LABELS[channel]}
                  </button>
                )
              })}
            </div>
            {selectedNotifyChannels.includes('mail') &&
            notifyChannelSpec.mailAddressCompanyNames.length > 0 ? (
              <label className="insurance-claim-form__field insurance-claim-form__field--full">
                <span className="insurance-claim-form__label">우편 안내 주소</span>
                <p className="claim-case-step__hint">
                  적용 보험사: {notifyChannelSpec.mailAddressCompanyNames.join(', ')}
                </p>
                <FormInput
                  value={readClaimDataString(commonData.claimData, 'notifyMailAddress', 'notify_mail_address')}
                  disabled={disabled}
                  onChange={(e) =>
                    patchClaimData({
                      notifyMailAddress: e.target.value,
                      notify_mail_address: e.target.value,
                    })
                  }
                />
              </label>
            ) : null}
            {selectedNotifyChannels.includes('fax') &&
            notifyChannelSpec.faxNumberCompanyNames.length > 0 ? (
              <label className="insurance-claim-form__field">
                <span className="insurance-claim-form__label">안내 팩스번호</span>
                <p className="claim-case-step__hint">
                  적용 보험사: {notifyChannelSpec.faxNumberCompanyNames.join(', ')}
                </p>
                <FormInput
                  format="phone"
                  value={readClaimDataString(commonData.claimData, 'notifyFax', 'notify_fax')}
                  disabled={disabled}
                  onChange={(e) =>
                    patchClaimData({
                      notifyFax: e.target.value,
                      notify_fax: e.target.value,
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