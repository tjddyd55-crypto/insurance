import { useMemo } from 'react'
import { GeneralRequestFieldsForm } from './GeneralRequestFieldsForm'
import { EMPTY_GENERAL_REQUEST } from '../domain/generalRequestFields'
import { FormButton, FormInput, FormSelect } from '../../../components/form'
import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
import { formatPhoneNumber } from '../../contacts/utils/phone'
import type { ContactCompanyCardDraft, ContactPersonDraft } from '../domain/contactCardWorkspaceModel'
import { applyCardCategoryChange, emptyContactRow } from '../domain/contactCardWorkspaceModel'
import {
  applyPickerCompanySelection,
  buildInsuranceCompanyPickerOptions,
} from '../domain/insuranceCompanyCatalogOptions'
import type { CompanyDirectoryEntry } from '../domain/types'
import { INSURANCE_TYPE_LABELS, INSURANCE_TYPE_ORDER, type InsuranceCategory } from '../domain/insuranceConstants'
import { CompanyCardInsurerTitle } from './CompanyCardInsurerTitle'

type CompanyContactEditableCardProps = {
  draft: ContactCompanyCardDraft
  directory: CompanyDirectoryEntry[]
  insurerCatalog: InsurerSite[]
  editingTab: InsuranceCategory
  allowExistingCompanyEdit: boolean
  enableGeneralRequest?: boolean
  lockCategory?: boolean
  logoPath?: string
  onChange: (next: ContactCompanyCardDraft) => void
  onRemoveCard: () => void
}

export function CompanyContactEditableCard({
  draft,
  directory,
  insurerCatalog,
  editingTab,
  allowExistingCompanyEdit,
  enableGeneralRequest = false,
  lockCategory = false,
  logoPath,
  onChange,
  onRemoveCard,
}: CompanyContactEditableCardProps) {
  const isGeneralRequest = enableGeneralRequest && draft.category === 'GENERAL'
  const crossTabEdit = draft.category !== editingTab
  const showCompanyMetadata = draft.isNew || allowExistingCompanyEdit
  const companyOptions = useMemo(
    () => buildInsuranceCompanyPickerOptions(directory, insurerCatalog, draft.category, enableGeneralRequest),
    [directory, draft.category, insurerCatalog, enableGeneralRequest],
  )
  if (draft.markedForDeletion) {
    return (
      <article className="company-card company-card--editing company-card--marked-delete">
        <div className="company-card__header">
          <CompanyCardInsurerTitle
            companyName={draft.companyName || '보험회사'}
            logoPath={logoPath}
          />
          <span className="company-card__delete-badge">삭제 예정</span>
        </div>
        <p className="company-card__delete-hint">{isGeneralRequest ? '저장하면 일반보험 설계의뢰 정보만 제거됩니다.' : '저장하면 이 보험사 카드의 담당자 연락처가 제거됩니다.'}</p>
        <FormButton variant="secondary" size="sm" onClick={() => onChange({ ...draft, markedForDeletion: false })}>
          삭제 취소
        </FormButton>
      </article>
    )
  }

  const updateContact = (rowKey: string, patch: Partial<ContactPersonDraft>) => {
    onChange({
      ...draft,
      contacts: draft.contacts.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)),
    })
  }

  const removeContact = (rowKey: string) => {
    const next = draft.contacts.filter((row) => row.rowKey !== rowKey)
    onChange({
      ...draft,
      contacts: next.length ? next : [emptyContactRow()],
    })
  }

  const addContact = () => {
    onChange({ ...draft, contacts: [...draft.contacts, emptyContactRow()] })
  }

  return (
    <article
      className={`company-card company-card--editing${crossTabEdit ? ' company-card--edit-cross-tab' : ''}`}
    >
      <div className="company-card__header">
        {showCompanyMetadata ? (
          <div className="company-card__new-meta">
            {!lockCategory ? <FormSelect
              className="field__control company-card__category-select"
              value={draft.category}
              onChange={(event) => {
                const category = event.target.value as InsuranceCategory
                onChange(
                  applyCardCategoryChange(draft, category, {
                    allowExisting: allowExistingCompanyEdit,
                  }),
                )
              }}
              options={INSURANCE_TYPE_ORDER.map((value) => ({
                value,
                label: INSURANCE_TYPE_LABELS[value],
              }))}
            /> : null}
            <FormSelect
              className="field__control company-card__company-select"
              value={draft.companyCode}
              onChange={(event) => {
                const companyCode = String(event.target.value ?? '')
                onChange(applyPickerCompanySelection(draft, companyCode, companyOptions, directory))
              }}
              options={[
                { value: '', label: '보험회사 선택' },
                ...companyOptions.map((row) => ({ value: row.companyCode, label: row.name })),
              ]}
            />
          </div>
        ) : (
          <CompanyCardInsurerTitle companyName={draft.companyName} logoPath={logoPath} />
        )}
        <FormButton
          variant="action"
          size="sm"
          className="company-card__remove"
          onClick={onRemoveCard}
          aria-label="보험회사 카드 삭제"
        >
          삭제
        </FormButton>
      </div>

      {isGeneralRequest ? <GeneralRequestFieldsForm value={draft.generalRequest ?? EMPTY_GENERAL_REQUEST} onChange={(generalRequest) => onChange({ ...draft, generalRequest })} /> : <>
      {!allowExistingCompanyEdit ? <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:8,marginBottom:12}}>
        {(['customerCenter','systemPhone','incallNumber','visitInfo'] as const).map((key,i)=><label key={key}>{['고객센터','전산문의','인콜번호','방문일 / 카톡 / 기타'][i]}<FormInput value={draft[key]} onChange={e=>onChange({...draft,[key]:e.target.value})}/></label>)}
      </div> : null}
      <div className="company-contacts-block company-contacts-block--editing">
        {draft.contacts.map((person) => (
          <div key={person.rowKey} className="contact-row contact-row--editing">
            <FormInput
              className="field__control contact-row__input"
              placeholder="담당자명"
              value={person.name}
              onChange={(event) => updateContact(person.rowKey, { name: event.target.value })}
            />
            <FormInput
              className="field__control contact-row__input"
              placeholder="직책"
              value={person.position}
              onChange={(event) => updateContact(person.rowKey, { position: event.target.value })}
            />
            <FormInput
              className="field__control contact-row__input"
              placeholder="전화번호"
              format="phone"
              value={person.phone}
              onChange={(event) => updateContact(person.rowKey, { phone: event.target.value })}
            />
            <FormButton
              variant="action"
              size="sm"
              className="contact-row__remove"
              onClick={() => removeContact(person.rowKey)}
              aria-label="담당자 삭제"
            >
              ×
            </FormButton>
          </div>
        ))}
      </div>

      <FormButton variant="secondary" size="sm" className="company-card__add-contact" onClick={addContact}>
        + 담당자 추가
      </FormButton>

      </>}
      {!isGeneralRequest && !draft.isNew && draft.contacts.some((row) => row.phone.trim()) ? (
        <p className="company-card__preview-hint visually-hidden" aria-hidden="true">
          {draft.contacts.map((row) => formatPhoneNumber(row.phone)).join(', ')}
        </p>
      ) : null}
    </article>
  )
}
