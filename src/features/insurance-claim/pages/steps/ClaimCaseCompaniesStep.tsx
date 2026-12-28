import { useEffect, useMemo, useState } from 'react'
import { FormButton } from '../../../../components/form'
import { fetchActiveInsurerSites, type InsurerSite } from '../../../insurer-sites/api/insurerSitesApi'
import type { ClaimCompanyAvailability, ClaimCaseRecord } from '../../api/claimCasesApi'
import { isClaimRequestLocked } from '../../utils/claimCaseHelpers'
import { resolveClaimCompanyLogoPath } from '../../utils/claimCompanyInsurerLogo'

export type ClaimCaseCompaniesStepProps = {
  companies: ClaimCompanyAvailability[]
  caseRecord: ClaimCaseRecord
  selectedIds: number[]
  busy: boolean
  error: string
  onToggle: (companyId: number) => void
  onClearAll: () => void
  onNext?: () => void
  /** wizard: 단계 이동 UI · panel: 좌측 고정 선택 패널 */
  variant?: 'wizard' | 'panel'
  /** 로고 매핑용 활성 설계사이트 목록(없으면 내부 fetch 시도) */
  insurerSites?: readonly InsurerSite[]
  authToken?: string
}

function ClaimCompanyLogo({ companyName, companyType, sites }: {
  companyName: string
  companyType: string
  sites: readonly InsurerSite[]
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const src = useMemo(
    () => resolveClaimCompanyLogoPath(companyName, companyType, sites),
    [companyName, companyType, sites],
  )
  const hidden = !src || failedSrc === src
  if (hidden) return null
  return (
    <img
      className="claim-company-option__logo"
      src={src}
      alt=""
      decoding="async"
      onError={() => setFailedSrc(src)}
    />
  )
}

function lockedCompanyIds(caseRecord: ClaimCaseRecord): Set<number> {
  const locked = new Set<number>()
  for (const req of caseRecord.requests ?? []) {
    if (isClaimRequestLocked(req.status)) {
      locked.add(req.insuranceCompanyId)
    }
  }
  return locked
}

export function ClaimCaseCompaniesStep({
  companies,
  caseRecord,
  selectedIds,
  busy,
  error,
  onToggle,
  onClearAll,
  onNext,
  variant = 'wizard',
  insurerSites: insurerSitesProp,
  authToken,
}: ClaimCaseCompaniesStepProps) {
  const isPanel = variant === 'panel'
  const locked = useMemo(() => lockedCompanyIds(caseRecord), [caseRecord])
  const isReclaim = caseRecord.entryType === 'reclaim'
  const [fetchedSites, setFetchedSites] = useState<InsurerSite[]>([])
  const insurerSites = insurerSitesProp ?? fetchedSites

  useEffect(() => {
    if (insurerSitesProp || !authToken) return
    let active = true
    void fetchActiveInsurerSites(authToken)
      .then((res) => {
        if (active) setFetchedSites(res.items ?? [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [authToken, insurerSitesProp])

  const renderGroup = (title: string, modifier: 'life' | 'non-life', items: ClaimCompanyAvailability[]) => (
    <section className={`claim-company-group claim-company-group--${modifier}`} aria-label={title}>
      <header className="claim-company-group__header">
        <h3 className="claim-company-group__title">{title}</h3>
      </header>
      <div className="claim-company-group__body">
        <div className="claim-company-group__list claim-company-group__list--multi">
          {items.map((company) => {
            const selected = selectedIds.includes(company.id)
            const isLocked = locked.has(company.id)
            const disabled = busy || isLocked || !company.ready
            return (
              <button
                key={company.id}
                type="button"
                aria-pressed={selected}
                className={`claim-company-option claim-company-option--multi${selected ? ' is-selected' : ''}${
                  !company.ready ? ' is-disabled-ready' : ''
                }`}
                disabled={disabled}
                onClick={() => onToggle(company.id)}
              >
                <ClaimCompanyLogo
                  companyName={company.companyName}
                  companyType={company.companyType}
                  sites={insurerSites}
                />
                <span className="claim-company-option__name">{company.companyName}</span>
                {!company.ready ? <span className="claim-company-option__badge">준비 중</span> : null}
                {isLocked ? <span className="claim-company-option__badge">생성됨(잠금)</span> : null}
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )

  return (
    <section
      className={`claim-case-step claim-case-step--companies${isPanel ? ' claim-company-panel claim-case-step--embedded' : ''}`}
    >
      {!isPanel ? <header className="claim-case-step__header">
        <h2>보험회사 선택</h2>
        <p>청구할 보험회사를 모두 선택하세요. 생명·손해 보험을 함께 선택할 수 있습니다.</p>
        {isReclaim ? (
          <p className="claim-case-step__hint">
            재청구 시 기존 내용과 첨부 유지 · 보험회사 새로 선택
          </p>
        ) : null}
      </header> : null}

      {error ? <p className="claim-case-step__error">{error}</p> : null}

      <div className="claim-company-groups claim-company-groups--two-column">
        {renderGroup(
          '생명보험',
          'life',
          companies.filter((c) => c.companyType === 'life'),
        )}
        {renderGroup(
          '손해보험',
          'non-life',
          companies.filter((c) => c.companyType !== 'life'),
        )}
      </div>

      <div className="claim-case-companies-chips">
        {selectedIds.map((id) => {
          const name = companies.find((c) => c.id === id)?.companyName ?? String(id)
          const isLocked = locked.has(id)
          return (
            <span key={id} className="claim-case-companies-chip">
              {name}
              {!isLocked ? (
                <button
                  type="button"
                  className="claim-case-companies-chip__remove"
                  aria-label={`${name} 선택 해제`}
                  disabled={busy}
                  onClick={() => onToggle(id)}
                >
                  ×
                </button>
              ) : null}
            </span>
          )
        })}
        {selectedIds.length > 0 ? (
          <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={onClearAll}>
            {isPanel ? '전체 해제' : '전체 취소'}
          </FormButton>
        ) : null}
      </div>

      {!isPanel && onNext ? (
        <footer className="claim-case-step__footer">
          <FormButton
            htmlType="button"
            variant="primary"
            disabled={busy || selectedIds.length === 0}
            onClick={onNext}
          >
            다음
          </FormButton>
        </footer>
      ) : null}
    </section>
  )
}