import { describe, expect, it, vi } from 'vitest'
import type { CustomerRecord } from '../domain/types'
import { normalizeCustomerNotesBag } from '../domain/types'
import {
  recordToBasicCoreDraft,
  saveCustomerBasicCoreInfo,
} from './customerBasicCoreSaveUtils'

const updateCustomerMock = vi.fn()
vi.mock('../api/customersApi', () => ({
  updateCustomer: (...args: unknown[]) => updateCustomerMock(...args),
}))

const baseCustomer = {
  id: 1,
  userId: 'u',
  name: '홍길동',
  ssn: '',
  gender: null,
  insuranceAge: null,
  nextAgeDate: null,
  isDriver: null,
  carType: '',
  notes: normalizeCustomerNotesBag({
    items: [],
    insuranceHistory: '',
    accountNumber: '국민 123',
    bankName: '국민은행',
    autoDebitDay: 15,
  }),
  phone: '',
  carrier: '',
  address: '',
  height: '',
  weight: '',
  job: '',
  driving: '',
  medical: '',
  carNumber: '',
  carModel: '',
  carYear: '',
  renewalDate: '',
  isFavorite: false,
  smsOptOut: false,
  createdAt: '',
} satisfies CustomerRecord

describe('customerBasicCoreSaveUtils', () => {
  it('draft includes account fields from customer notes', () => {
    const draft = recordToBasicCoreDraft(baseCustomer)
    expect(draft.autoDebitDay).toBe(15)
    expect(draft.bankName).toBe('국민은행')
  })

  it('save payload includes autoDebitDay key', async () => {
    updateCustomerMock.mockResolvedValueOnce(baseCustomer)
    const draft = recordToBasicCoreDraft(baseCustomer)
    await saveCustomerBasicCoreInfo({
      token: 't',
      customer: baseCustomer,
      draft: { ...draft, autoDebitDay: null },
    })
    expect(updateCustomerMock).toHaveBeenCalledWith(
      't',
      1,
      expect.objectContaining({
        notes: expect.objectContaining({
          autoDebitDay: null,
          accountNumber: '국민 123',
          bankName: '국민은행',
        }),
      }),
    )
  })
})