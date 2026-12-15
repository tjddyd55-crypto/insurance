import type { FormSelectOption } from '../../../components/form'
import type { CustomerNote, CustomerNotesBag } from '../domain/types'

export const CUSTOMER_AUTO_DEBIT_DAY_UNSET_VALUE = ''

/** 조회 화면 표시: 매월 N일 / null·미설정이면 빈 문자열 */
export function formatCustomerAutoDebitDayDisplay(day: number | null | undefined): string {
  if (day == null || !Number.isInteger(day) || day < 1 || day > 31) {
    return ''
  }
  return `매월 ${day}일`
}

export function parseAutoDebitDayFromUnknown(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') {
    return null
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (Number.isInteger(n) && n >= 1 && n <= 31) {
    return n
  }
  return null
}

export function autoDebitDayToFormSelectValue(day: number | null | undefined): string {
  if (day == null) {
    return CUSTOMER_AUTO_DEBIT_DAY_UNSET_VALUE
  }
  return String(day)
}

export function autoDebitDayFromFormSelectValue(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }
  return parseAutoDebitDayFromUnknown(trimmed)
}

export const CUSTOMER_AUTO_DEBIT_DAY_FORM_OPTIONS: FormSelectOption[] = [
  { value: CUSTOMER_AUTO_DEBIT_DAY_UNSET_VALUE, label: '미설정' },
  ...Array.from({ length: 31 }, (_, i) => {
    const day = i + 1
    return { value: String(day), label: `${day}일` }
  }),
]

export function buildCustomerNotesPayloadForSave(input: {
  items: CustomerNote[]
  insuranceHistory: string
  accountNumber: string
  bankName: string
  treatmentHistoryNote: string
  medicationHistoryNote: string
  autoDebitDay: number | null
}): CustomerNotesBag {
  return {
    items: input.items,
    insuranceHistory: input.insuranceHistory.trim(),
    accountNumber: input.accountNumber.trim(),
    bankName: input.bankName.trim().slice(0, 50),
    treatmentHistoryNote: input.treatmentHistoryNote.trim(),
    medicationHistoryNote: input.medicationHistoryNote.trim(),
    autoDebitDay: input.autoDebitDay,
  }
}