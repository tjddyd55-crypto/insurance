import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaimCaseCommonData } from '../../api/claimCasesApi'
import ClaimCaseInfoStep from './ClaimCaseInfoStep'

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

function renderStep(claimData: Record<string, string> = {}, extra: Partial<ClaimCaseCommonData> = {}) {
  const commonData = { ...minimalCommon(claimData), ...extra }
  return renderToStaticMarkup(
    <ClaimCaseInfoStep
      commonData={commonData}
      templateFields={[]}
      templateLoading={false}
      disabled={false}
      saveState="idle"
      saveError=""
      overflowFieldKey={null}
      customerMatches={[]}
      customerQuery=""
      onCustomerQueryChange={vi.fn()}
      onCustomerSearch={vi.fn()}
      onPickCustomerForRole={vi.fn()}
      onChange={vi.fn()}
      onSaveNow={vi.fn()}
      onNext={vi.fn()}
    />,
  )
}

function sectionIndex(html: string, title: string): number {
  return html.indexOf(`<h3>${title}</h3>`)
}

describe('ClaimCaseInfoStep (t952 SUI1)', () => {
  it('renders sections in spec order', () => {
    const html = renderStep()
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
  })

  it('does not render insurer template auto field list', () => {
    const html = renderStep()
    expect(html.includes('claim-template-fields')).toBe(false)
  })

  it('disease hides accident datetime/place', () => {
    const html = renderStep({ claimType: 'disease' })
    expect(html.includes('datetime-local')).toBe(false)
    expect(html.includes('>사고장소<')).toBe(false)
    expect(html.includes('사고경위 및 치료내용')).toBe(true)
  })

  it('injury shows accident datetime and place', () => {
    const html = renderStep({ claimType: 'injury' })
    expect(html.includes('datetime-local')).toBe(true)
    expect(html.includes('>사고장소<')).toBe(true)
  })

  it('contractor different shows detail inputs', () => {
    const html = renderStep({}, { contractorMode: 'different', contractor: { name: '', ssn: '', phone: '' } })
    expect(html.includes('피보험자와의 관계')).toBe(true)
    expect(html.match(/고객 불러오기|고객 검색/) != null).toBe(true)
  })

  it('beneficiary custom shows detail inputs', () => {
    const html = renderStep({}, { beneficiaryMode: 'custom', beneficiary: { name: '', ssn: '', phone: '' } })
    expect(html.includes('피보험자와의 관계')).toBe(true)
  })

  it('manual account shows bank fields', () => {
    const html = renderStep({}, { paymentData: { accountType: 'normal', holderMode: 'insured' } })
    expect(html.includes('은행명')).toBe(true)
    expect(html.includes('계좌번호')).toBe(true)
    expect(html.includes('예금주 주민등록번호')).toBe(true)
  })

  it('notify target defaults to insured label in UI', () => {
    const html = renderStep({ notifyTarget: 'insured' })
    expect(html.includes('보상안내 받으실 분')).toBe(true)
    expect(html.includes('claim-case-info__claim-type-btn--selected')).toBe(true)
    expect(html.includes('>피보험자</button>')).toBe(true)
  })
})