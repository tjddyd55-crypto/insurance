// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaimCaseCommonData } from '../../api/claimCasesApi'
import { readNotifyChannelsFromClaimData } from '../../utils/claimCaseHelpers'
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

describe('ClaimCaseInfoStep conditional multi-insurer UI', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    listCustomerRelationsMock.mockResolvedValue([])
    listCustomerRelationGroupsMock.mockResolvedValue([])
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  const mixedSummaries = [
    {
      companyId: 1,
      companyName: '삼성생명',
      fieldKeys: ['claim_identity_resident_id', 'claim_identity_issuer'],
    },
    {
      companyId: 2,
      companyName: '라이나생명',
      fieldKeys: ['claim_notify_channel_sms', 'claim_notify_mail_address'],
    },
  ]

  it('renders conditional sections with 적용 보험사 hints', () => {
    const { container, root } = renderStep({ claimType: 'disease' }, {}, {
      selectedCompanyFieldSummaries: mixedSummaries,
    })
    expect(container.textContent).toContain('신분증(신원확인증) 정보')
    expect(container.textContent).toContain('적용 보험사: 삼성생명')
    expect(container.textContent).toContain('안내 방법 (복수 선택 가능)')
    expect(container.textContent).toContain('적용 보험사: 라이나생명')
    act(() => root.unmount())
  })

  it.each(['pc', 'mobile'] as const)(
    'places notify channel UI inside insurance-claim-page--%s ancestor',
    (platform) => {
      const shell = document.createElement('main')
      shell.className = `page insurance-claim-page insurance-claim-page--${platform}`
      document.body.appendChild(shell)
      const root = createRoot(shell)
      act(() => {
        root.render(
          <ClaimCaseInfoStep
            commonData={minimalCommon({ claimType: 'disease' })}
            templateFields={[]}
            templateLoading={false}
            disabled={false}
            saveState="idle"
            saveError=""
            overflowFieldKey={null}
            token="test-token"
            insuredCustomerId={99}
            selectedCompanyFieldSummaries={mixedSummaries}
            onPickCustomerForRole={vi.fn()}
            onChange={vi.fn()}
            onSaveNow={vi.fn()}
            onNext={vi.fn()}
          />,
        )
      })
      expect(shell.classList.contains(`insurance-claim-page--${platform}`)).toBe(true)
      const notifyChannels = shell.querySelector('.claim-case-info__notify-channels')
      expect(notifyChannels).toBeTruthy()
      expect(shell.contains(notifyChannels)).toBe(true)
      act(() => root.unmount())
      shell.remove()
    },
  )

  it('shows union identity inputs after selecting 신분증 종류', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      { claimType: 'disease', identityType: 'resident_id' },
      {},
      { selectedCompanyFieldSummaries: mixedSummaries, onChange },
    )
    expect(container.textContent).toContain('발급일자')
    expect(container.textContent).toContain('발급기관명')
    expect(container.textContent?.includes('운전면허번호')).toBe(false)
    act(() => root.unmount())
  })

  it('선택 안 함 시 신분증 상세 필드를 claimData에서 함께 제거한다', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      {
        claimType: 'disease',
        identityType: 'resident_id',
        identity_type: 'resident_id',
        identityIssueDate: '2020-01-15',
        identity_issue_date: '2020-01-15',
        identityIssuer: '서울시청',
        identity_issuer: '서울시청',
      },
      {},
      { selectedCompanyFieldSummaries: mixedSummaries, onChange },
    )
    const noneBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('선택 안 함'),
    )
    expect(noneBtn).toBeTruthy()
    act(() => noneBtn!.click())
    const last = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(last.claimData.identityType).toBe('')
    expect(last.claimData.identity_type).toBe('')
    expect(last.claimData.identityIssuer).toBe('')
    expect(last.claimData.identity_issuer).toBe('')
    expect(last.claimData.identityIssueDate).toBe('')
    act(() => root.unmount())
  })

  it('selecting identity type updates claimData via onChange', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {},
      { selectedCompanyFieldSummaries: mixedSummaries, onChange },
    )
    const residentBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('주민등록증'),
    )
    expect(residentBtn).toBeTruthy()
    act(() => residentBtn!.click())
    expect(onChange).toHaveBeenCalled()
    const last = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(last.claimData.identityType).toBe('resident_id')
    act(() => root.unmount())
  })

  it('defaults SMS into claimData when notify section is visible and unset', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms'] },
    ]
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {},
      { selectedCompanyFieldSummaries: summaries, onChange },
    )
    expect(onChange).toHaveBeenCalled()
    const last = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(last.claimData.notifyChannels).toBe(JSON.stringify(['sms']))
    act(() => {
      root.render(
        <ClaimCaseInfoStep
          commonData={last}
          templateFields={[]}
          templateLoading={false}
          disabled={false}
          saveState="idle"
          saveError=""
          overflowFieldKey={null}
          token="test-token"
          insuredCustomerId={99}
          selectedCompanyFieldSummaries={summaries}
          onPickCustomerForRole={vi.fn()}
          onChange={onChange}
          onSaveNow={vi.fn()}
          onNext={vi.fn()}
        />,
      )
    })
    const smsBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('문자(SMS)'),
    )
    expect(smsBtn?.className).toContain('--selected')
    act(() => root.unmount())
  })

  it('does not override saved notify channel selections or explicit empty', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms'] },
    ]
    const { root } = renderStep(
      { claimType: 'disease', notifyChannels: JSON.stringify(['phone']) },
      {},
      { selectedCompanyFieldSummaries: summaries, onChange },
    )
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())

    const onChangeEmpty = vi.fn()
    const { root: root2 } = renderStep(
      { claimType: 'disease', notifyChannels: JSON.stringify([]) },
      {},
      { selectedCompanyFieldSummaries: summaries, onChange: onChangeEmpty },
    )
    expect(onChangeEmpty).not.toHaveBeenCalled()
    act(() => root2.unmount())
  })

  it('does not re-select SMS after user clears notify channels', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms', 'claim_notify_channel_phone'] },
    ]
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {},
      { selectedCompanyFieldSummaries: summaries, onChange },
    )
    const afterDefault = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    onChange.mockClear()
    act(() => {
      root.render(
        <ClaimCaseInfoStep
          commonData={afterDefault}
          templateFields={[]}
          templateLoading={false}
          disabled={false}
          saveState="idle"
          saveError=""
          overflowFieldKey={null}
          token="test-token"
          insuredCustomerId={99}
          selectedCompanyFieldSummaries={summaries}
          onPickCustomerForRole={vi.fn()}
          onChange={onChange}
          onSaveNow={vi.fn()}
          onNext={vi.fn()}
        />,
      )
    })
    const smsBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('문자(SMS)'),
    )
    expect(smsBtn).toBeTruthy()
    act(() => smsBtn!.click())
    const cleared = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(cleared.claimData.notifyChannels).toBe(JSON.stringify([]))
    onChange.mockClear()
    act(() => {
      root.render(
        <ClaimCaseInfoStep
          commonData={cleared}
          templateFields={[]}
          templateLoading={false}
          disabled={false}
          saveState="idle"
          saveError=""
          overflowFieldKey={null}
          token="test-token"
          insuredCustomerId={99}
          selectedCompanyFieldSummaries={summaries}
          onPickCustomerForRole={vi.fn()}
          onChange={onChange}
          onSaveNow={vi.fn()}
          onNext={vi.fn()}
        />,
      )
    })
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('does not auto-default SMS for signed or generated cases', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms'] },
    ]
    const { root } = renderStep(
      { claimType: 'disease' },
      {},
      {
        selectedCompanyFieldSummaries: summaries,
        onChange,
        notifyDefaultContext: { caseStatus: 'ready', requests: [{ status: 'ready' }] },
      },
    )
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())

    const onChangeDraftSigned = vi.fn()
    const { root: root2 } = renderStep(
      { claimType: 'disease' },
      {},
      {
        selectedCompanyFieldSummaries: summaries,
        onChange: onChangeDraftSigned,
        notifyDefaultContext: {
          caseStatus: 'draft',
          requests: [{ status: 'signature_pending' }],
        },
      },
    )
    expect(onChangeDraftSigned).not.toHaveBeenCalled()
    act(() => root2.unmount())
  })

  it('does not apply SMS default while templateLoading', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms'] },
    ]
    const { root } = renderStep(
      { claimType: 'disease' },
      {},
      {
        selectedCompanyFieldSummaries: summaries,
        templateLoading: true,
        onChange,
        notifyDefaultContext: { selectedCompanyIds: [2], templateLoading: true },
      },
    )
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('does not apply SMS default when summaries are stale vs selected insurers', () => {
    const onChange = vi.fn()
    const staleSummaries = [
      { companyId: 1, companyName: '삼성생명', fieldKeys: ['claim_notify_channel_sms'] },
    ]
    const { root } = renderStep(
      { claimType: 'disease' },
      {},
      {
        selectedCompanyFieldSummaries: staleSummaries,
        templateLoading: false,
        onChange,
        notifyDefaultContext: { selectedCompanyIds: [2], templateLoading: false },
      },
    )
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('does not overwrite legacy claim_notify_channel_sms storage with SMS default', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms'] },
    ]
    const { root } = renderStep(
      { claimType: 'disease', claim_notify_channel_sms: 'agree' },
      {},
      { selectedCompanyFieldSummaries: summaries, onChange },
    )
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('keeps SMS off after enabling phone then clearing SMS', () => {
    const onChange = vi.fn()
    const summaries = [
      { companyId: 2, companyName: '라이나생명', fieldKeys: ['claim_notify_channel_sms', 'claim_notify_channel_phone'] },
    ]
    const { container, root } = renderStep(
      { claimType: 'disease', notifyChannels: JSON.stringify(['sms', 'phone']) },
      {},
      { selectedCompanyFieldSummaries: summaries, onChange },
    )
    expect(onChange).not.toHaveBeenCalled()
    const smsBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('문자(SMS)'),
    )
    act(() => smsBtn!.click())
    const phoneOnly = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(readNotifyChannelsFromClaimData(phoneOnly.claimData)).toEqual(['phone'])
    onChange.mockClear()
    act(() => {
      root.render(
        <ClaimCaseInfoStep
          commonData={phoneOnly}
          templateFields={[]}
          templateLoading={false}
          disabled={false}
          saveState="idle"
          saveError=""
          overflowFieldKey={null}
          token="test-token"
          insuredCustomerId={99}
          selectedCompanyFieldSummaries={summaries}
          onPickCustomerForRole={vi.fn()}
          onChange={onChange}
          onSaveNow={vi.fn()}
          onNext={vi.fn()}
        />,
      )
    })
    expect(onChange).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('omits notify channel UI for insurers without notify fields', () => {
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {},
      {
        selectedCompanyFieldSummaries: [
          { companyId: 1, companyName: '삼성생명', fieldKeys: ['claim_identity_resident_id'] },
        ],
      },
    )
    expect(container.textContent?.includes('안내 방법 (복수 선택 가능)')).toBe(false)
    act(() => root.unmount())
  })

  it('shows mail/fax auxiliary inputs without email text field or excluded fields', () => {
    const summaries = [
      {
        companyId: 1,
        companyName: '라이나생명',
        fieldKeys: [
          'claim_notify_channel_mail',
          'claim_notify_mail_address',
          'claim_notify_channel_fax',
          'claim_notify_fax',
        ],
      },
    ]
    const { container, root } = renderStep(
      {
        claimType: 'disease',
        notifyChannels: JSON.stringify(['mail', 'fax']),
      },
      {},
      { selectedCompanyFieldSummaries: summaries },
    )
    expect(container.textContent).toContain('우편 안내 주소')
    expect(container.textContent).toContain('안내 팩스번호')
    expect(container.textContent?.includes('claim_notify_email')).toBe(false)
    expect(container.textContent?.includes('병원명')).toBe(false)
    expect(container.textContent?.includes('진단명')).toBe(false)
    expect(container.textContent?.includes('하시는 일')).toBe(false)
    const emailInputs = [...container.querySelectorAll('input')].filter((el) =>
      (el.getAttribute('placeholder') ?? '').includes('@'),
    )
    expect(emailInputs.length).toBe(0)
    act(() => root.unmount())
  })

  it('minor shows guardian confirmation block without default name inputs', () => {
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {
        insured: { name: '미성년', ssn: '150101-3234567', phone: '', address: '', job: '' },
        contractorMode: 'different',
        contractor: { name: '부모', ssn: '800101-1234567', phone: '010-1111-2222' },
      },
    )
    expect(container.textContent).toContain('법정대리인 확인')
    expect(container.textContent).not.toContain('법정대리인 (미성년 피보험자)')
    expect(container.querySelector('.claim-case-info__guardian-confirm')).toBeTruthy()
    act(() => root.unmount())
  })

  it('toggles guardianConfirmedAsContractor when confirming contractor as guardian', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {
        insured: { name: '미성년', ssn: '150101-3234567', phone: '', address: '', job: '' },
        contractorMode: 'different',
        contractor: { name: '부모', ssn: '800101-1234567', phone: '010-1111-2222', relationToInsured: '모' },
      },
      { onChange },
    )
    const confirmBtn = container.querySelector('.claim-case-info__guardian-confirm') as HTMLButtonElement
    act(() => confirmBtn.click())
    const last = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(last.guardianConfirmedAsContractor).toBe(true)
    expect(last.guardianMode).toBe('contractor')
    expect(last.guardian).toBeNull()
    act(() => root.unmount())
  })

  it('resets guardian confirmation when contractor name changes', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {
        insured: { name: '미성년', ssn: '150101-3234567', phone: '', address: '', job: '' },
        contractorMode: 'different',
        contractor: { name: '부모', ssn: '800101-1234567', phone: '010-1111-2222' },
        guardianConfirmedAsContractor: true,
      },
      { onChange },
    )
    const nameInput = [...container.querySelectorAll('input')].find(
      (el) => (el as HTMLInputElement).value === '부모',
    ) as HTMLInputElement
    act(() => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setValue?.call(nameInput, '다른부모')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
      nameInput.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const last = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(last.guardianConfirmedAsContractor).toBe(false)
    act(() => root.unmount())
  })

  it('shows custom guardian inputs only in guardianMode custom', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {
        insured: { name: '미성년', ssn: '150101-3234567', phone: '', address: '', job: '' },
        contractorMode: 'same',
        contractor: { name: '', ssn: '', phone: '' },
      },
      { onChange },
    )
    expect(container.textContent).toContain('별도 입력')
    const toggle = container.querySelector('.claim-case-info__guardian-custom-toggle') as HTMLButtonElement
    act(() => toggle.click())
    expect(onChange.mock.calls.at(-1)?.[0].guardianMode).toBe('custom')
    act(() => root.unmount())
  })

  it('minor with guardian2 insurer shows 법정대리인 2 and updates guardian2', () => {
    const onChange = vi.fn()
    const { container, root } = renderStep(
      { claimType: 'disease' },
      {
        insured: { name: '미성년', ssn: '150101-3234567', phone: '', address: '', job: '' },
        contractorMode: 'different',
        contractor: { name: '부모', ssn: '800101-1234567', phone: '010-1111-2222' },
      },
      {
        onChange,
        selectedCompanyFieldSummaries: [
          { companyId: 1, companyName: '한화생명', fieldKeys: ['signature_guardian_2'] },
        ],
      },
    )
    expect(container.textContent).toContain('법정대리인 2')
    expect(container.textContent).toContain('적용 보험사: 한화생명')
    const nameInputs = [...container.querySelectorAll('input')].filter(
      (el) => (el as HTMLInputElement).value === '',
    )
    const g2Name = container.querySelector('.claim-case-info__subsection input') as HTMLInputElement
    expect(g2Name).toBeTruthy()
    act(() => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setValue?.call(g2Name, '공동친권자')
      g2Name.dispatchEvent(new Event('input', { bubbles: true }))
      g2Name.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onChange).toHaveBeenCalled()
    const last = onChange.mock.calls.at(-1)?.[0] as ClaimCaseCommonData
    expect(last.guardian2?.name).toBe('공동친권자')
    expect(nameInputs.length).toBeGreaterThan(0)
    act(() => root.unmount())
  })
})