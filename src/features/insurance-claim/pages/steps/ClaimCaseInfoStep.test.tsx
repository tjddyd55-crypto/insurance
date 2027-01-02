// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseCommonData } from '../../api/claimCasesApi'
import ClaimCaseInfoStep from './ClaimCaseInfoStep'

const searchCustomersMock = vi.fn()
const listCustomerRelationsMock = vi.fn()
const listCustomerRelationGroupsMock = vi.fn()

vi.mock('../../../customers/api/customersApi', () => ({
  getCustomerById: async () => ({ id: 5, name: '부모님', gender: 'female', ssn: '900102-2000000', phone: '01011112222' }),
  searchCustomers: (...args: unknown[]) => searchCustomersMock(...args),
}))

vi.mock('../../../customers/api/customerExtraApi', () => ({
  listCustomerRelations: (...args: unknown[]) => listCustomerRelationsMock(...args),
}))

vi.mock('../../../customers/api/customerRelationGroupsApi', () => ({
  listCustomerRelationGroups: (...args: unknown[]) => listCustomerRelationGroupsMock(...args),
}))

function minimalCommon(claimData: Record<string, string> = {}): ClaimCaseCommonData {
  return {
    insured: { name: '홍길동', ssn: '900101-1234567', phone: '010-1234-5678', address: '서울', job: '회사원' },
    contractorMode: 'same',
    contractor: { name: '', ssn: '', phone: '' },
    beneficiaryMode: 'insured',
    beneficiary: { name: '', ssn: '', phone: '' },
    claimData,
    paymentData: { accountType: 'auto_debit' },
  }
}

function renderStep(
  claimData: Record<string, string> = {},
  extra: Partial<ClaimCaseCommonData> = {},
  stepProps: Partial<React.ComponentProps<typeof ClaimCaseInfoStep>> = {},
) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const onPickCustomerForRole = vi.fn()
  const commonData = { ...minimalCommon(claimData), ...extra }
  act(() => {
    root.render(
      <ClaimCaseInfoStep
        commonData={commonData}
        templateFields={stepProps.templateFields ?? []}
        templateLoading={false}
        disabled={false}
        saveState="idle"
        saveError=""
        overflowFieldKey={null}
        token="test-token"
        insuredCustomerId={99}
        onPickCustomerForRole={onPickCustomerForRole}
        onChange={vi.fn()}
        onSaveNow={vi.fn()}
        onNext={vi.fn()}
        {...stepProps}
      />,
    )
  })
  return { container, root, onPickCustomerForRole }
}

function sectionIndex(html: string, title: string): number {
  return html.indexOf(`<h3>${title}</h3>`)
}

describe('ClaimCaseInfoStep (t955 R1)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    searchCustomersMock.mockReset()
    listCustomerRelationsMock.mockReset()
    listCustomerRelationGroupsMock.mockReset()
    listCustomerRelationsMock.mockResolvedValue([])
    listCustomerRelationGroupsMock.mockResolvedValue([])
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders sections in spec order', () => {
    const { container, root } = renderStep()
    const html = container.innerHTML
    const order = [
      '피보험자',
      '계약자',
      '수익자',
      '보상안내 받으실 분',
      '사고정보',
      '보험금 수령계좌',
    ]
    let prev = -1
    for (const title of order) {
      const idx = sectionIndex(html, title)
      expect(idx, title).toBeGreaterThan(prev)
      prev = idx
    }
    act(() => root.unmount())
  })

  it('does not render 고객 불러오기 button', () => {
    const { container, root } = renderStep(
      {},
      { contractorMode: 'different', contractor: { name: '', ssn: '', phone: '' } },
    )
    const legacyLoadBtn = [...container.querySelectorAll('button')].some(
      (b) => b.textContent?.trim() === '고객 불러오기',
    )
    expect(legacyLoadBtn).toBe(false)
    act(() => root.unmount())
  })

  it('typing in contractor search calls searchCustomers and shows results', async () => {
    vi.useFakeTimers()
    searchCustomersMock.mockResolvedValue([
      { id: 2, name: '김계약', phone: '010-9999-8888', ssn: '' },
    ])
    const { container, root, onPickCustomerForRole } = renderStep(
      {},
      { contractorMode: 'different', contractor: { name: '', ssn: '', phone: '' } },
    )
    const input = container.querySelector('.claim-person-search input') as HTMLInputElement
    expect(input).toBeTruthy()
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    act(() => {
      setValue?.call(input, '김')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260)
    })
    expect(searchCustomersMock).toHaveBeenCalledWith('test-token', '김', { limit: 50 })
    expect(container.textContent).toContain('김계약')
    const selectBtn = container.querySelector(
      'button[aria-label="김계약 선택"]',
    ) as HTMLButtonElement
    expect(selectBtn).toBeTruthy()
    act(() => selectBtn.click())
    expect(onPickCustomerForRole).toHaveBeenCalledWith('contractor', 2)
    vi.useRealTimers()
    act(() => root.unmount())
  })

  it('연계고객 불러오기 lists mocked relations', async () => {
    listCustomerRelationsMock.mockResolvedValue([
      {
        relatedCustomerId: 5,
        relatedName: '부모님',
        relatedPhone: '010-1111-2222',
        createdAt: '',
      },
    ])
    const { container, root, onPickCustomerForRole } = renderStep(
      {},
      { contractorMode: 'different', contractor: { name: '', ssn: '', phone: '' } },
    )
    const linkedBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('연계고객 불러오기'),
    )
    expect(linkedBtn).toBeTruthy()
    await act(async () => {
      linkedBtn!.click()
      await Promise.resolve()
    })
    expect(listCustomerRelationsMock).toHaveBeenCalledWith('test-token', 99)
    expect(container.textContent).toContain('부모님 · 여')
    expect(container.textContent).toMatch(/1990\.\s*01\.\s*02/)
    const selectBtn = container.querySelector(
      'button[aria-label="부모님 선택"]',
    ) as HTMLButtonElement
    act(() => selectBtn.click())
    expect(onPickCustomerForRole).toHaveBeenCalledWith('contractor', 5)
    act(() => root.unmount())
  })

  it("notify options include 설계사 and 별도 지정", () => {
    const { container, root } = renderStep()
    expect(container.textContent).toContain('설계사')
    expect(container.textContent).toContain('별도 지정')
    expect(container.textContent?.includes('보험설계사')).toBe(false)
    act(() => root.unmount())
  })

  it('별도 지정 shows name/phone only when template has claim_notify_name', () => {
    const without = renderStep({ notifyTarget: 'other' })
    expect(without.container.textContent?.includes('>이름<')).toBe(false)
    act(() => without.root.unmount())

    const withField = renderStep(
      { notifyTarget: 'other' },
      {},
      {
        templateFields: [{ fieldKey: 'claim_notify_name' }, { fieldKey: 'claim_notify_extra_phone' }],
      },
    )
    expect(withField.container.textContent).toContain('이름')
    expect(withField.container.textContent).toContain('연락처')
    act(() => withField.root.unmount())
  })

  it('별도 지정 uses templateFieldKeys (union drops customer-mapped claim_notify_name)', () => {
    const { container, root } = renderStep(
      { notifyTarget: 'other' },
      {},
      { templateFields: [], templateFieldKeys: ['claim_notify_name', 'claim_notify_phone'] },
    )
    expect(container.querySelector('.claim-case-info__notify-other')).not.toBeNull()
    expect(container.querySelector('.claim-case-info__notify-other')?.textContent).toContain('이름')
    expect(container.querySelector('.claim-case-info__notify-other')?.textContent).toContain('연락처')
    act(() => root.unmount())
  })

  it('별도 지정 shows phone when only claim_notify_phone is on template (no extra_phone)', () => {
    const { container, root } = renderStep(
      { notifyTarget: 'other' },
      {},
      { templateFields: [], templateFieldKeys: ['claim_notify_phone'] },
    )
    expect(container.querySelector('.claim-case-info__notify-other')).not.toBeNull()
    expect(container.querySelector('.claim-case-info__notify-other')?.textContent).toContain('연락처')
    act(() => root.unmount())
  })

  it('manual account shows bank, account number, holder only', () => {
    const { container, root } = renderStep(
      {},
      { paymentData: { accountType: 'normal', holderMode: 'custom' } },
    )
    expect(container.textContent).toContain('은행명')
    expect(container.textContent).toContain('계좌번호')
    expect(container.textContent).toContain('예금주')
    expect(container.textContent?.includes('예금주 주민등록번호')).toBe(false)
    const holderIdx = container.textContent?.indexOf('예금주') ?? -1
    const ssnIdx = container.textContent?.indexOf('예금주 주민등록번호') ?? -1
    expect(ssnIdx).toBe(-1)
    expect(holderIdx).toBeGreaterThan(-1)
    act(() => root.unmount())
  })

  it('description textarea uses at least 4 rows', () => {
    const { container, root } = renderStep({ claimType: 'disease' })
    const textarea = container.querySelector('textarea.claim-case-info__description-textarea')
    expect(textarea?.getAttribute('rows')).toBe('4')
    act(() => root.unmount())
  })

  it('does not expose internal mapping field keys in UI (t967)', () => {
    const { container, root } = renderStep(
      {
        claim_intake_new: 'Y',
        claim_type_other: '1',
        description: '테스트',
      },
      {},
      {
        templateFields: [
          {
            fieldKey: 'claim_intake_new',
            label: 'claim_intake_new',
            fieldType: 'checkbox',
          },
          {
            fieldKey: 'claim_type_other',
            label: 'claim_type_other',
            fieldType: 'checkbox',
          },
        ],
      },
    )
    expect(container.textContent?.includes('claim_intake_new')).toBe(false)
    expect(container.textContent?.includes('claim_type_other')).toBe(false)
    act(() => root.unmount())
  })

  it('accident info uses single column stack without placeholder row', () => {
    const { container, root } = renderStep({ claimType: 'injury' })
    expect(container.querySelector('.claim-case-info__accident-stack')).toBeTruthy()
    expect(container.querySelector('.claim-case-info__accident-mode-placeholder')).toBeNull()
    expect(container.querySelector('.claim-case-info__accident-pair')).toBeNull()
    const stack = container.querySelector('.claim-case-info__accident-stack')
    const stackHtml = stack?.innerHTML ?? ''
    const typeIdx = stackHtml.indexOf('사고 유형')
    const datetimeIdx = stackHtml.indexOf('사고일시')
    const placeIdx = stackHtml.indexOf('사고장소')
    const descIdx = stackHtml.indexOf('사고경위 및 치료내용')
    expect(typeIdx).toBeGreaterThan(-1)
    expect(datetimeIdx).toBeGreaterThan(typeIdx)
    expect(placeIdx).toBeGreaterThan(datetimeIdx)
    expect(descIdx).toBeGreaterThan(placeIdx)
    act(() => root.unmount())
  })
})