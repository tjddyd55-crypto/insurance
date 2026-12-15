import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CUSTOMER_DETAIL_CORE_SECTIONS } from '../../config/customerDetailCoreSectionOrder'
import { CustomerCarsQuickSection } from './CustomerCarsQuickSection'
import { CustomerFireInsuranceQuickSection } from './CustomerFireInsuranceQuickSection'
import { CustomerBusinessQuickSection } from './CustomerBusinessQuickSection'
import { CustomerSpecialDatesQuickSection } from './CustomerSpecialDatesQuickSection'

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const indexCss = readFileSync(join(srcRoot, 'index.css'), 'utf8')
const specialDatesSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'CustomerSpecialDatesQuickSection.tsx'),
  'utf8',
)

const baseCustomer: import('../../domain/types').CustomerRecord = {
  id: 1,
  userId: 'test-agent',
  createdAt: '2026-01-01T00:00:00Z',
  insuranceAge: null,
  nextAgeDate: null,
  driving: '',
  name: '홍길동',
  ssn: '',
  phone: '',
  carrier: '',
  address: '',
  height: '',
  weight: '',
  job: '',
  medical: '',
  gender: null,
  isDriver: null,
  carType: '',
  carNumber: '',
  carModel: '',
  carYear: '',
  renewalDate: '',
  notes: {
    items: [],
    insuranceHistory: '',
    accountNumber: '',
    bankName: '',
    treatmentHistoryNote: '',
    medicationHistoryNote: '',
    autoDebitDay: null,
  },
  isFavorite: false,
  smsOptOut: false,
  inflowSource: null,
  referrerName: null,
  businessInfo: null,
}

describe('CustomerDetailQuickCrud sections', () => {
  it('keeps six core accordion section ids without extra sections', () => {
    expect(CUSTOMER_DETAIL_CORE_SECTIONS.map((section) => section.id)).toEqual([
      'basic',
      'vehicle',
      'linked',
      'fireInsurance',
      'business',
      'alertDates',
    ])
  })

  it('renders car quick add button and AppDateInput modal fields', () => {
    const html = renderToStaticMarkup(
      <CustomerCarsQuickSection customer={baseCustomer} token="tok" enabled={false} embedded />,
    )
    expect(html).toContain('+ 자동차 추가')
    expect(html).toContain('등록된 자동차 정보가 없습니다.')
  })

  it('renders fire quick add button', () => {
    const html = renderToStaticMarkup(
      <CustomerFireInsuranceQuickSection customer={baseCustomer} token="tok" enabled={false} embedded />,
    )
    expect(html).toContain('+ 소재지 추가')
    expect(html).toContain('등록된 화재보험 소재지가 없습니다.')
  })

  it('numbers visible fire insurance locations consecutively without changing address values', () => {
    const location = (id: number, address: string, memo = '') => ({
      id,
      customerId: baseCustomer.id,
      address,
      memo,
      sortOrder: id,
      createdAt: '',
      updatedAt: '',
    })
    const first = location(1, '(05321) 테스트 소재지 A 201호', '테스트 메모')
    const second = location(3, '테스트 소재지 B')
    const render = (fireInsuranceLocations: ReturnType<typeof location>[]) =>
      renderToStaticMarkup(
        <CustomerFireInsuranceQuickSection
          customer={{ ...baseCustomer, fireInsuranceLocations }}
          token="tok"
          enabled={false}
          embedded
        />,
      )
    const multiple = render([first, location(2, ''), second])
    expect(multiple).toContain('소재지 1')
    expect(multiple).toContain('소재지 2')
    expect(multiple).not.toContain('소재지 3')
    const cards = multiple.match(/<article[^>]*>[\s\S]*?<\/article>/g) ?? []
    expect(cards).toHaveLength(2)
    expect(cards[0]).toMatch(/<h5[^>]*>소재지 1<\/h5>[\s\S]*?>주소<\/span>[\s\S]*?>메모<\/span>/)
    expect(cards[1]).toMatch(/<h5[^>]*>소재지 2<\/h5>[\s\S]*?>주소<\/span>[\s\S]*?>메모<\/span>/)
    expect(cards[0]).toContain(first.address)
    expect(cards[0]).toContain(first.memo)
    expect(cards[1]).toContain(second.address)
    expect(cards[1]).toContain('>—</span>')
    const remaining = render([second])
    expect(remaining).toContain('소재지 1')
    expect(remaining).not.toContain('소재지 2')
    expect(remaining).toContain(second.address)
  })

  it('renders business quick register button', () => {
    const html = renderToStaticMarkup(
      <CustomerBusinessQuickSection customer={baseCustomer} token="tok" embedded />,
    )
    expect(html).toContain('+ 사업자 정보 등록')
  })

  it('renders special date quick add button', () => {
    const html = renderToStaticMarkup(
      <CustomerSpecialDatesQuickSection customer={baseCustomer} token="tok" enabled={false} embedded />,
    )
    expect(html).toContain('+ 알림일 추가')
    expect(html).toContain('등록된 알림일이 없습니다.')
    expect(html).not.toContain('customer-quick-crud-card__fields--inline')
  })

  it('lays designated dates out as a horizontal name and date row', () => {
    expect(specialDatesSource).toContain('customer-special-date-row__title')
    expect(specialDatesSource).toContain('customer-special-date-row__date')
    expect(specialDatesSource).not.toContain('customer-quick-crud-card__fields--inline')
    expect(indexCss).not.toContain('customer-quick-crud-card__fields--inline')
    expect(indexCss).toMatch(/\.customer-special-date-row\s*\{[^}]*flex-wrap:\s*nowrap/s)
    expect(indexCss).toMatch(/\.customer-special-date-row__date\s*\{[^}]*white-space:\s*nowrap/s)
    expect(indexCss).toMatch(/\.customer-special-date-row__title\s*\{[^}]*word-break:\s*keep-all/s)
  })
})
