import './newsletterCollections.css'
import { useEffect, useId, useRef, useState } from 'react'
import { FormButton, FormInput } from '../../../../components/form'
import {
  countSelectedInCategory,
  insurerFilterDropdownLabel,
  normalizeInsurerCompanyCode,
  type NewsletterInsurerFilterCompany,
} from '../../utils/newsletterInsurerFilter'
import type { NewsletterInsurerFilterDirectoryState } from '../../hooks/useNewsletterInsurerFilterState'

export type NewsletterInsurerFilterOpenPanel = 'life' | 'nonLife' | null

type DropdownProps = {
  panelId: string
  baseLabel: string
  companies: NewsletterInsurerFilterCompany[]
  selectedCodes: ReadonlySet<string>
  open: boolean
  onOpenChange: (open: boolean) => void
  onToggleCode: (companyCode: string) => void
  counts?: ReadonlyMap<string, number> | null
  loadFailed: boolean
}

function InsurerFilterDropdown({
  panelId,
  baseLabel,
  companies,
  selectedCodes,
  open,
  onOpenChange,
  onToggleCode,
  counts,
  loadFailed,
}: DropdownProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const selectedCount = countSelectedInCategory(selectedCodes, companies)
  const label = insurerFilterDropdownLabel(baseLabel, selectedCount)

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Node)) {
        return
      }
      if (rootRef.current?.contains(target)) {
        return
      }
      onOpenChange(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onOpenChange])

  return (
    <div className="newsletter-insurer-filter__dropdown" ref={rootRef}>
      <FormButton
        variant="secondary"
        size="sm"
        htmlType="button"
        aria-expanded={open}
        aria-controls={panelId}
        className={
          selectedCount > 0
            ? 'newsletter-insurer-filter__trigger newsletter-insurer-filter__trigger--active'
            : 'newsletter-insurer-filter__trigger'
        }
        onClick={() => onOpenChange(!open)}
      >
        {label}
      </FormButton>
      {open ? (
        <div
          id={panelId}
          role="group"
          aria-label={`${baseLabel} 선택`}
          className="newsletter-insurer-filter__panel"
        >
          {loadFailed ? (
            <p className="newsletter-insurer-filter__panel-empty">불러오지 못했습니다.</p>
          ) : companies.length === 0 ? (
            <p className="newsletter-insurer-filter__panel-empty">목록이 비어 있습니다.</p>
          ) : (
            <ul className="newsletter-insurer-filter__list">
              {companies.map((company) => {
                const codeKey = normalizeInsurerCompanyCode(company.companyCode)
                const inputId = `${panelId}-${codeKey}`
                const count = counts ? counts.get(codeKey) ?? 0 : null
                const checked = selectedCodes.has(codeKey)
                return (
                  <li key={codeKey}>
                    <label className="newsletter-insurer-filter__option" htmlFor={inputId}>
                      <FormInput
                        id={inputId}
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleCode(company.companyCode)}
                      />
                      <span className="newsletter-insurer-filter__company-name">{company.name}</span>
                      {count != null && (
                        <span className={count === 0 ? 'newsletter-insurer-filter__count newsletter-insurer-filter__count--zero' : 'newsletter-insurer-filter__count'}>
                          {count}건
                        </span>
                      )}
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}

export function NewsletterInsurerFilterToolbarControls({
  directoryState,
  counts,
  selectedCodes,
  openPanel,
  onOpenPanelChange,
  onToggleCode,
  onReset,
}: {
  directoryState: NewsletterInsurerFilterDirectoryState
  counts?: ReadonlyMap<string, number> | null
  selectedCodes: ReadonlySet<string>
  openPanel: NewsletterInsurerFilterOpenPanel
  onOpenPanelChange: (panel: NewsletterInsurerFilterOpenPanel) => void
  onToggleCode: (companyCode: string) => void
  onReset: () => void
}) {
  const lifePanelId = useId()
  const nonLifePanelId = useId()
  const loadFailed = directoryState.status === 'error'
  const lifeCompanies = directoryState.status === 'ready' ? directoryState.life : []
  const nonLifeCompanies = directoryState.status === 'ready' ? directoryState.nonLife : []

  return (
    <>
      <InsurerFilterDropdown
        panelId={lifePanelId}
        baseLabel="생명보험"
        companies={lifeCompanies}
        selectedCodes={selectedCodes}
        open={openPanel === 'life'}
        onOpenChange={(next) => onOpenPanelChange(next ? 'life' : null)}
        onToggleCode={onToggleCode}
        counts={counts}
        loadFailed={loadFailed}
      />
      <InsurerFilterDropdown
        panelId={nonLifePanelId}
        baseLabel="손해보험"
        companies={nonLifeCompanies}
        selectedCodes={selectedCodes}
        open={openPanel === 'nonLife'}
        onOpenChange={(next) => onOpenPanelChange(next ? 'nonLife' : null)}
        onToggleCode={onToggleCode}
        counts={counts}
        loadFailed={loadFailed}
      />
      <FormButton variant="secondary" size="sm" htmlType="button" onClick={onReset}>
        초기화
      </FormButton>
    </>
  )
}

export function NewsletterInsurerFilterTags({
  selectedCodes,
  codeToName,
  onRemoveCode,
}: {
  selectedCodes: ReadonlySet<string>
  codeToName: ReadonlyMap<string, string>
  onRemoveCode: (companyCode: string) => void
}) {
  if (selectedCodes.size === 0) {
    return null
  }
  const tags = [...selectedCodes]
    .map((code) => ({ code, name: codeToName.get(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))

  return (
    <div className="newsletter-insurer-filter__tags" role="list">
      {tags.map((tag) => (
        <span key={tag.code} className="newsletter-insurer-filter__tag" role="listitem">
          <span className="newsletter-insurer-filter__tag-label">{tag.name}</span>
          <button
            type="button"
            className="newsletter-insurer-filter__tag-remove"
            aria-label={`${tag.name} 선택 해제`}
            onClick={() => onRemoveCode(tag.code)}
          >
            ×
          </button>
        </span>
      ))}
    </div>
  )
}

/** 훅 없이 패널 열림 상태만 로컬로 쓸 때 */
export function useNewsletterInsurerFilterOpenPanel() {
  const [openPanel, setOpenPanel] = useState<NewsletterInsurerFilterOpenPanel>(null)
  return { openPanel, setOpenPanel }
}