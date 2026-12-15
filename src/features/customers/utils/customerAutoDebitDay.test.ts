import { describe, expect, it } from 'vitest'
import {
  buildCustomerNotesPayloadForSave,
  formatCustomerAutoDebitDayDisplay,
  parseAutoDebitDayFromUnknown,
} from './customerAutoDebitDay'

describe('formatCustomerAutoDebitDayDisplay', () => {
  it('formats valid day', () => {
    expect(formatCustomerAutoDebitDayDisplay(15)).toBe('매월 15일')
  })

  it('returns empty for unset', () => {
    expect(formatCustomerAutoDebitDayDisplay(null)).toBe('')
  })
})

describe('buildCustomerNotesPayloadForSave', () => {
  it('includes autoDebitDay and trims account fields only', () => {
    const bag = buildCustomerNotesPayloadForSave({
      items: [],
      insuranceHistory: '  h  ',
      accountNumber: '  123  ',
      bankName: '  국민  ',
      treatmentHistoryNote: '',
      medicationHistoryNote: '',
      autoDebitDay: 3,
    })
    expect(bag.autoDebitDay).toBe(3)
    expect(bag.accountNumber).toBe('123')
    expect(bag.bankName).toBe('국민')
    expect(bag.insuranceHistory).toBe('h')
  })

  it('sends null when unset', () => {
    const bag = buildCustomerNotesPayloadForSave({
      items: [],
      insuranceHistory: '',
      accountNumber: '국민',
      bankName: '',
      treatmentHistoryNote: '',
      medicationHistoryNote: '',
      autoDebitDay: null,
    })
    expect(bag.autoDebitDay).toBe(null)
    expect(bag.accountNumber).toBe('국민')
  })
})

describe('parseAutoDebitDayFromUnknown', () => {
  it('rejects invalid numbers', () => {
    expect(parseAutoDebitDayFromUnknown(32)).toBe(null)
    expect(parseAutoDebitDayFromUnknown(15)).toBe(15)
  })
})