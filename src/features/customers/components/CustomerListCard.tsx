import { memo, useState, type Dispatch, type FormEvent, type KeyboardEvent, type SetStateAction } from 'react'
import { EXPANDABLE_CARD_INVALID_ID, useExpandableCard } from '../../../hooks/useExpandableCard'
import { FormButton, FormInput } from '../../../components/form'
import type { CustomerIndustryTemplate } from '../../customer-templates/customerTemplate.types'
import type { CustomerRecord } from '../domain/types'
import { getCustomerListMetrics } from '../utils/customerListMetrics'
import { isGovernmentIndustryTemplate } from '../utils/governmentCustomerUi'
import { buildGovernmentCustomerStatusSummary, formatGovernmentListMetaSecondaryLine } from '../utils/governmentCustomerStatusSummary'
import { formatIndustryCustomerListSecondaryLine } from '../utils/industryCustomerListSummary'
import type { CustomerEditFormState } from '../types/customerEditForm'
import CustomerDetailReadView from './CustomerDetailReadView'
import CustomerEditForm from './CustomerEditForm'
import { CustomerWorkspaceActions } from './CustomerWorkspaceActions'
import { CustomerGenderText } from './CustomerGenderText'
import { CustomerInsuranceAgeDdayInline } from './CustomerInsuranceAgeDdayInline'

function customerInsuranceDisplay(c: CustomerRecord): {
  ageText: string
  dateText: string
  maturityYmd: string | null
  insuranceAgeNum: number | null
} {
  const m = getCustomerListMetrics(c)
  return {
    ageText: m.insuranceAge != null ? `${m.insuranceAge}세` : '—',
    dateText: m.maturityYmd ?? '—',
    maturityYmd: m.maturityYmd,
    insuranceAgeNum: m.insuranceAge,
  }
}

function customerPhoneHref(phone: string | undefined, scheme: 'tel' | 'sms'): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (digits.length < 8) {
    return null
  }
  return `${scheme}:${digits}`
}

/** 카드 상단: API가 phone / phoneNumber / phone_number 중 무엇으로 주든 통일 */
function resolveCustomerListPhone(
  customer: CustomerRecord & { phoneNumber?: unknown; phone_number?: unknown },
): string {
  const raw = customer.phoneNumber ?? customer.phone_number ?? customer.phone ?? ''
  if (raw == null) {
    return ''
  }
  return typeof raw === 'string' ? raw : String(raw)
}

/**
 * 전화 아이콘 — 이모지(📞)는 OS/브라우저에서 멀티컬러 비트맵으로 그려져 `color`/`text-*`가
 * 적용되지 않는 경우가 많음. SVG + currentColor로 테마·부모 링크와 분리해 색을 준다.
 */
function CustomerListTelSvg({
  hasPhone,
  withLinkHover,
}: {
  hasPhone: boolean
  withLinkHover?: boolean
}) {
  const tone = hasPhone
    ? withLinkHover
      ? 'h-5 w-5 shrink-0 !text-green-500 transition-colors group-hover:!text-green-400 active:!text-green-600'
      : 'h-5 w-5 shrink-0 !text-green-500 transition-colors'
    : 'h-5 w-5 shrink-0 text-gray-400 transition-colors'
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={tone}
      aria-hidden
    >
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  )
}

/** PC 고객 헤더 복사 액션 — 전화 SVG와 동일하게 currentColor stroke icon */
function CustomerListCopySvg() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0 text-gray-500 transition-colors"
      aria-hidden
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

/** PC 고객 상세 하단 삭제 액션 */
function CustomerListDeleteSvg() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="customer-detail-delete-footer__icon"
      aria-hidden
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}

export type CustomerSsnDupHighlight = {
  groupLabel: number
  color: string
}

export type { CustomerEditFormState }

export type CustomerListCardProps = {
  customer: CustomerRecord
  ssnDupHighlight: CustomerSsnDupHighlight | undefined
  isSelectMode: boolean
  selectedCustomerIds: string[]
  setSelectedCustomerIds: Dispatch<SetStateAction<string[]>>
  expandedId: number | null
  setExpandedId: Dispatch<SetStateAction<number | null>>
  onSelectCustomer: (c: CustomerRecord) => void
  editingId: number | null
  editForm: CustomerEditFormState | null
  setEditForm: Dispatch<SetStateAction<CustomerEditFormState | null>>
  onEditSubmit: (e: FormEvent<HTMLFormElement>) => void | Promise<void>
  onEditSaveRequest: () => void | Promise<void>
  editSaving: boolean
  editStatusText?: string
  carFeatureEnabled: boolean
  contractSignaturesEnabled: boolean
  gaExcelEnabled: boolean
  claimsFeatureEnabled: boolean
  onCopyCustomer: (c: CustomerRecord) => void
  onStartEdit: (c: CustomerRecord) => void
  onCancelEdit: () => void
  onDeleteCustomer: (c: CustomerRecord) => void
  onOpenFilesModal: (customerId: number) => void
  onOpenConsultationsModal: (customerId: number) => void
  onOpenPremiumPayments: (customerId: number) => void
  onOpenAutoModal: (customerId: number) => void
  onOpenSignatures: (customerId: number) => void
  onOpenGaModal: (customerId: number) => void
  onOpenPersonalMessage: (customerId: number) => void
  onOpenClaims: (customerId: number) => void
  onOpenMemos: (customerId: number) => void
  onOpenOnMap: (customerId: number) => void
  /** 모바일 카드 상단 복사 피드백(부모 `CustomersPage` 상태) */
  mobileCopyFeedback: { customerId: number; message: string; tone: 'success' | 'error' } | null
  onOpenRelatedCustomer: (customerId: number, customerName?: string) => void
  onCustomerUpdated?: (customer: CustomerRecord) => void
  token: string | null
  onToggleFavorite: (c: CustomerRecord) => void | Promise<void>
  /**
   * PC/Mobile 분기를 컴포넌트 내부 `useIsMobile()` 호출이 아니라 부모에서 내려주는
   * 명시적 variant 로 받는다 (AGENTS.md §8-5 Tier 4).
   * 상위 `CustomersPage` 는 이미 동일 세션에서 `isMobile` 을 계산해 View 를 분기하므로,
   * 자식 카드는 그 값을 그대로 내려받아 쓰면 된다 — 훅이 여러 곳에서 중복 호출되지 않는다.
   */
  variant: 'pc' | 'mobile'
  /** 고객 목록 요약: 보험 GA 는 레거시 KPI, 그 외 업종은 정적 템플릿 listColumns 기반 */
  crmIsInsuranceLayout: boolean
  crmIndustryTemplate: CustomerIndustryTemplate
}

const CustomerListCard = memo(function CustomerListCard({
  customer: c,
  ssnDupHighlight,
  isSelectMode,
  selectedCustomerIds,
  setSelectedCustomerIds,
  expandedId,
  setExpandedId,
  onSelectCustomer,
  editingId,
  editForm,
  setEditForm,
  onEditSubmit,
  onEditSaveRequest,
  editSaving,
  editStatusText,
  carFeatureEnabled,
  contractSignaturesEnabled,
  gaExcelEnabled,
  claimsFeatureEnabled,
  onCopyCustomer,
  onStartEdit,
  onCancelEdit,
  onDeleteCustomer,
  onOpenFilesModal,
  onOpenConsultationsModal,
  onOpenPremiumPayments,
  onOpenAutoModal,
  onOpenSignatures,
  onOpenGaModal,
  onOpenPersonalMessage,
  onOpenClaims,
  onOpenMemos,
  onOpenOnMap,
  mobileCopyFeedback,
  onOpenRelatedCustomer,
  onCustomerUpdated,
  token,
  onToggleFavorite,
  variant,
  crmIsInsuranceLayout,
  crmIndustryTemplate,
}: CustomerListCardProps) {
  const isMobile = variant === 'mobile'
  /** 확장 헤더 액션: PC는 헤더 복사 아이콘 + 하단 삭제, 모바일은 수정/삭제를 고객명 오른쪽에 고정한다. */
  const isEditingThisCard = editingId === c.id && Boolean(editForm)
  const useFullEditForm = isMobile || !crmIsInsuranceLayout
  const [mobileInfoExpanded, setMobileInfoExpanded] = useState(false)
  const validCustomerId =
    c != null &&
    typeof c === 'object' &&
    typeof c.id === 'number' &&
    Number.isFinite(c.id)
      ? c.id
      : null

  const expandableCardId = validCustomerId ?? EXPANDABLE_CARD_INVALID_ID
  const {
    expanded,
    detailClosing,
    showExpandedChrome,
    toggleExpanded,
    handleDetailTransitionEnd,
  } = useExpandableCard({
    cardId: expandableCardId,
    expandedId,
    setExpandedId,
    interactionDisabled: isSelectMode,
  })

  if (
    c == null ||
    typeof c !== 'object' ||
    typeof c.id !== 'number' ||
    !Number.isFinite(c.id)
  ) {
    console.error('[CustomerListCard] Invalid customer render')
    return null
  }

  const showPcHeaderCopyAction = !isMobile && showExpandedChrome && !isEditingThisCard
  const showDetailToolbar = isMobile || isEditingThisCard
  const showPcDeleteFooter = !isMobile && !isEditingThisCard

  const ins = customerInsuranceDisplay(c)
  const phone = resolveCustomerListPhone(c)
  const hasPhone = typeof phone === 'string' && phone.trim() !== ''
  const smsHref = customerPhoneHref(phone, 'sms')
  const telHref = customerPhoneHref(phone, 'tel')
  const isGovTemplate = isGovernmentIndustryTemplate(crmIndustryTemplate)
  const govListSummary = isGovTemplate ? buildGovernmentCustomerStatusSummary(c, crmIndustryTemplate) : null
  const govMetaLine =
    govListSummary != null &&
    (govListSummary.hasAnySignal || govListSummary.secondaryLine.trim().length > 0)
      ? formatGovernmentListMetaSecondaryLine(govListSummary)
      : govListSummary != null
        ? formatIndustryCustomerListSecondaryLine(c, crmIndustryTemplate)
        : null

  function handleSummaryKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (isSelectMode) {
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggleExpanded()
      onSelectCustomer(c)
    }
  }
  return (
    <li
      id={`customer-${c.id}`}
      data-customer-id={c.id}
      className={`record-card customer-card customer-expand-card transition-all duration-150 ease-out${
        isSelectMode ? ' customer-expand-card--select-mode' : ''
      }${expanded ? ' customer-expand-card--focal' : ''}`}
      data-customer-card-id={c.id}
    >
      {isSelectMode ? (
        <div className="customer-expand-card__select">
          <FormInput
            type="checkbox"
            checked={selectedCustomerIds.includes(String(c.id))}
            onChange={() => {
              const id = String(c.id)
              setSelectedCustomerIds((prev) =>
                prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
              )
            }}
            onClick={(e) => e.stopPropagation()}
            aria-label={`${c.name} 선택`}
          />
        </div>
      ) : null}
      <div className="customer-expand-card__main">
        <div
          className={`customer-expand-summary${isSelectMode ? '' : ' customer-expand-summary--toggle transition-transform duration-100 ease-out active:scale-[0.98]'}`}
          role={isSelectMode ? undefined : 'button'}
          tabIndex={isSelectMode ? undefined : 0}
          aria-expanded={isSelectMode ? undefined : showExpandedChrome}
          aria-label={
            isSelectMode ? undefined : `${c.name} 상세 ${showExpandedChrome ? '접기' : '펼치기'}`
          }
          onClick={() => {
            toggleExpanded()
            onSelectCustomer(c)
          }}
          onKeyDown={handleSummaryKeyDown}
        >
          <span className="customer-expand-summary__content w-full min-w-0">
            <div className="flex justify-between items-center gap-2 w-full min-w-0">
              <div className="min-w-0 flex-1">
                <div className="customer-card-text-name flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    className={`customer-card-name-primary font-semibold${ssnDupHighlight ? ' customer-name-ssn-dup' : ''}`}
                    style={ssnDupHighlight ? { color: ssnDupHighlight.color } : undefined}
                  >
                    {ssnDupHighlight ? (
                      <span
                        className="customer-name-ssn-dup__badge"
                        aria-label={`중복 그룹 ${ssnDupHighlight.groupLabel}`}
                      >
                        [{ssnDupHighlight.groupLabel}]
                      </span>
                    ) : null}
                    {c.name}
                  </span>
                  <CustomerGenderText
                    gender={c.gender}
                    ssn={c.ssn}
                    className="text-sm font-normal"
                  />
                  {crmIsInsuranceLayout ? (
                    <span className="text-sm text-[var(--text-secondary)] font-normal">
                      보험나이 {ins.ageText}
                    </span>
                  ) : null}
                </div>
                {c.contractStatus === 'UNCONTRACTED' && c.deviceContactLabels?.length ? (
                  <div className="text-sm text-[var(--text-secondary)]">{c.deviceContactLabels.join(' · ')}</div>
                ) : null}
                <div className="text-sm text-[var(--text-secondary)] customer-card-summary-meta mt-0.5">
                  {crmIsInsuranceLayout ? (
                    <>
                      상령일: {ins.dateText}
                      <CustomerInsuranceAgeDdayInline
                        nextAgeDate={c.nextAgeDate ?? ins.maturityYmd}
                        className="customer-list-card__insurance-dday"
                      />
                    </>
                  ) : govListSummary != null ? (
                    <div className="gov-customer-list-summary">
                      {govListSummary.badges.length > 0 ? (
                        <div className="gov-customer-list-badges" role="list" aria-label="진행 상태">
                          {govListSummary.badges.map((b, i) => (
                            <span
                              key={`${b.label}-${i}`}
                              role="listitem"
                              className={`gov-customer-list-badge gov-customer-list-badge--${b.tone}`}
                            >
                              {b.label}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="gov-customer-list-meta-line">{govMetaLine}</div>
                    </div>
                  ) : (
                    formatIndustryCustomerListSecondaryLine(c, crmIndustryTemplate)
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div
                  className="customer-card__actions"
                  role="presentation"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {showPcHeaderCopyAction ? (
                    <div className="icon-box icon-box--copy">
                      <FormButton
                        htmlType="button"
                        variant="action"
                        className="customer-card__copy-action"
                        title="카톡 복사 형식으로 복사"
                        aria-label="고객 정보 복사"
                        onClick={(e) => {
                          e.stopPropagation()
                          void onCopyCustomer(c)
                        }}
                      >
                        <CustomerListCopySvg />
                      </FormButton>
                    </div>
                  ) : null}
                  <div className="icon-box">
                    <FormButton
                      htmlType="button"
                      variant="action"
                      className="text-lg leading-none disabled:opacity-50"
                      aria-label={c.isFavorite ? '즐겨찾기 해제' : '즐겨찾기'}
                      aria-pressed={c.isFavorite}
                      disabled={!token?.trim()}
                      onClick={(e) => {
                        e.stopPropagation()
                        void onToggleFavorite(c)
                      }}
                    >
                      {c.isFavorite ? (
                        <span className="text-yellow-400" aria-hidden>
                          ★
                        </span>
                      ) : (
                        <span className="text-gray-400" aria-hidden>
                          ☆
                        </span>
                      )}
                    </FormButton>
                  </div>
                  {/* 전화/문자 아이콘은 모바일(터치 디바이스)에서만 의미가 있어 PC에서는 DOM 자체를 넣지 않는다.
                      CSS display:none 대신 조건부 렌더로 의도를 명시해 향후 유틸리티 override 위험을 제거한다. */}
                  {isMobile ? (
                    <>
                      <div className="icon-box icon-box--sms">
                        {smsHref ? (
                          <a
                            href={smsHref}
                            className="text-lg text-blue-500 leading-none"
                            aria-label="문자 보내기"
                            onClick={(e) => e.stopPropagation()}
                          >
                            💬
                          </a>
                        ) : (
                          <span className="text-lg opacity-35 grayscale" aria-hidden>
                            💬
                          </span>
                        )}
                      </div>
                      <div className="icon-box icon-box--tel">
                        {telHref ? (
                          <a
                            href={telHref}
                            className="group transition-opacity hover:opacity-90 active:opacity-80"
                            aria-label="전화 걸기"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <CustomerListTelSvg hasPhone withLinkHover />
                          </a>
                        ) : (
                          <span aria-hidden>
                            <CustomerListTelSvg hasPhone={hasPhone} />
                          </span>
                        )}
                      </div>
                    </>
                  ) : null}
                </div>
                <span className="customer-expand-summary__hint" aria-hidden="true">
                  {showExpandedChrome ? '▲' : '▼'}
                </span>
              </div>
            </div>
          </span>
        </div>

        <div
            className={`customer-expand-detail${detailClosing ? ' customer-expand-detail--closing' : ''}`}
            hidden={!expanded && !detailClosing}
            onClick={(e) => e.stopPropagation()}
            onTransitionEnd={handleDetailTransitionEnd}
          >
            {!isEditingThisCard && isMobile ? (
              <>
                <CustomerWorkspaceActions
                  variant="mobile"
                  customerId={c.id}
                  customerName={c.name}
                  customerPhone={c.phone ?? c.phoneNumber ?? ''}
                  carFeatureEnabled={carFeatureEnabled}
                  contractSignaturesEnabled={contractSignaturesEnabled}
                  gaExcelEnabled={gaExcelEnabled}
                  claimsFeatureEnabled={claimsFeatureEnabled}
                  onOpenFilesModal={onOpenFilesModal}
                  onOpenConsultationsModal={onOpenConsultationsModal}
                  onOpenPremiumPayments={onOpenPremiumPayments}
                  onOpenAutoModal={onOpenAutoModal}
                  onOpenSignatures={onOpenSignatures}
                  onOpenGaModal={onOpenGaModal}
                  onOpenPersonalMessage={onOpenPersonalMessage}
                  onOpenClaims={onOpenClaims}
                  onOpenMemos={onOpenMemos}
                  onOpenOnMap={onOpenOnMap}
                  onCopyCustomerInfo={() => void onCopyCustomer(c)}
                />
                {mobileCopyFeedback?.customerId === c.id ? (
                  <p
                    id={`customer-${c.id}-copy-feedback`}
                    className={`customer-mobile-copy-feedback customer-mobile-copy-feedback--${mobileCopyFeedback.tone}`}
                    role="status"
                    aria-live="polite"
                  >
                    {mobileCopyFeedback.message}
                  </p>
                ) : null}
                <FormButton
                  htmlType="button"
                  variant="secondary"
                  className="button button--secondary button--full customer-detail-toggle-btn"
                  onClick={() => setMobileInfoExpanded((prev) => !prev)}
                >
                  {mobileInfoExpanded ? '고객 정보 접기 ▲' : '고객 정보 펼치기 ▼'}
                </FormButton>
              </>
            ) : null}

            {!isMobile || mobileInfoExpanded ? (
              <>
                {showDetailToolbar ? (
                  <div
                    className={`customer-detail-toolbar customer-card-expanded-header${
                      isMobile
                        ? ' customer-detail-toolbar--mobile-actions'
                        : ' customer-detail-toolbar--pc-save-cancel'
                    }`}
                  >
                    {isMobile ? (
                      <div className="customer-detail-toolbar__title customer-card-expanded-header__name">
                        {c.name}
                      </div>
                    ) : null}
                    <div
                      className={`customer-detail-action-bar${
                        isEditingThisCard
                          ? isMobile
                            ? ' customer-detail-action-bar--mobile-save-cancel-row'
                            : ' customer-detail-action-bar--pc-save-cancel-row'
                          : ' customer-detail-action-bar--edit-delete-row'
                      }`}
                    >
                      {isEditingThisCard ? (
                        <>
                          <FormButton
                            htmlType="button"
                            variant="primary"
                            size="sm"
                            className="customer-detail-action-button customer-detail-action-button--save-inline"
                            title="변경 저장"
                            aria-label="저장"
                            disabled={editSaving}
                            loading={editSaving}
                            loadingText="저장 중…"
                            onClick={() => void onEditSaveRequest()}
                          >
                            저장
                          </FormButton>
                          <FormButton
                            htmlType="button"
                            variant="secondary"
                            size="sm"
                            className="customer-detail-action-button customer-detail-action-button--cancel-inline"
                            title="편집 취소"
                            aria-label="취소"
                            disabled={editSaving}
                            onClick={onCancelEdit}
                          >
                            취소
                          </FormButton>
                        </>
                      ) : (
                        <>
                          {useFullEditForm ? (
                            <FormButton
                              htmlType="button"
                              variant="secondary"
                              size="sm"
                              className="customer-detail-action-button"
                              title="고객 정보 수정"
                              aria-label="수정"
                              onClick={() => onStartEdit(c)}
                            >
                              수정
                            </FormButton>
                          ) : null}
                          <FormButton
                            htmlType="button"
                            variant="danger"
                            size="sm"
                            className="customer-detail-action-button customer-detail-action-button--danger"
                            title="고객 삭제"
                            aria-label="삭제"
                            onClick={() => void onDeleteCustomer(c)}
                          >
                            삭제
                          </FormButton>
                        </>
                      )}
                    </div>
                  </div>
                ) : null}
                {useFullEditForm && editingId === c.id && editForm ? (
                  <CustomerEditForm
                    customerId={c.id}
                    editForm={editForm}
                    setEditForm={setEditForm}
                    onEditSubmit={onEditSubmit}
                    onEditSaveRequest={onEditSaveRequest}
                    saving={editSaving}
                    statusText={editStatusText}
                    onCancelEdit={onCancelEdit}
                    isInsuranceLayout={crmIsInsuranceLayout}
                    crmIndustryTemplate={crmIndustryTemplate}
                    surfaceVariant={variant}
                  />
                ) : (
                  <CustomerDetailReadView
                    customer={c}
                    ins={ins}
                    token={token}
                    expandedId={expandedId}
                    fetchCarsEnabled={expanded && (!useFullEditForm || editingId !== c.id)}
                    onOpenRelatedCustomer={onOpenRelatedCustomer}
                    onCustomerUpdated={onCustomerUpdated}
                    crmIsInsuranceLayout={crmIsInsuranceLayout}
                    crmIndustryTemplate={crmIndustryTemplate}
                    surfaceVariant={variant}
                  />
                )}
                {showPcDeleteFooter ? (
                  <div className="customer-detail-delete-footer">
                    <FormButton
                      htmlType="button"
                      variant="danger"
                      size="sm"
                      className="customer-detail-delete-footer__button"
                      title="고객 삭제"
                      aria-label="고객 삭제"
                      onClick={() => void onDeleteCustomer(c)}
                    >
                      <CustomerListDeleteSvg />
                      고객 삭제
                    </FormButton>
                  </div>
                ) : null}
              <div className="customer-expand-section-divider" role="presentation" />
            </>
          ) : null}
          </div>
      </div>
    </li>
  )
})

export default CustomerListCard
