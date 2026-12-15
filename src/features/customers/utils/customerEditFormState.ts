import type { CustomerRecord } from '../domain/types'
import { normalizeCustomerNotesBag } from '../domain/types'
import type { CustomerEditFormState } from '../types/customerEditForm'
import { customerRecordToCarFormItems } from './customerCarFormUtils'
import { normalizeCustomerCarrierForForm } from '../config/customerMobileCarrier.config'
import { resolveMedicalHistoryFromCustomer } from './customerMedicalHistory'
import { inferGenderFromResidentNumberDigits } from './inferGenderFromResidentNumberDigits'
import { customerBusinessInfoToForm } from '../domain/customerBusinessInfo'
import { createEmptyCustomerFireInsuranceLocation } from './customerFireInsuranceLocationFormUtils'

export function inferIsDriverFromDriving(driving: string): boolean | null {
  const t = String(driving ?? '').trim()
  if (!t) {
    return null
  }
  if (t.includes('운전 안함') || t.includes('안 함')) {
    return false
  }
  if (t.startsWith('운전함') || t === '운전') {
    return true
  }
  return null
}

export function recordToEditForm(c: CustomerRecord): CustomerEditFormState {
  let isDriver = c.isDriver
  if (isDriver == null) {
    isDriver = inferIsDriverFromDriving(c.driving)
  }
  const storedGender = c.gender ?? null
  const medicalHistory = resolveMedicalHistoryFromCustomer(c)
  return {
    name: c.name ?? '',
    gender: storedGender ?? inferGenderFromResidentNumberDigits(c.ssn ?? '') ?? null,
    ssn: c.ssn ?? '',
    phone: c.phone ?? '',
    carrier: normalizeCustomerCarrierForForm(c.carrier),
    birthDate: c.birthDate ? String(c.birthDate).slice(0, 10) : '',
    address: c.address ?? '',
    addressDetail: '',
    zonecode: '',
    addressSido: c.addressSido ?? '',
    addressSigungu: c.addressSigungu ?? '',
    addressEupmyeondong: c.addressEupmyeondong ?? '',
    addressRegionCaptured: Boolean(c.addressSido || c.addressSigungu || c.addressEupmyeondong),
    height: c.height ?? '',
    weight: c.weight ?? '',
    job: c.job ?? '',
    isDriver,
    carType: c.carType ?? '',
    treatmentHistoryNote: medicalHistory.treatmentHistoryNote,
    medicationHistoryNote: medicalHistory.medicationHistoryNote,
    insuranceHistory: normalizeCustomerNotesBag(c.notes).insuranceHistory,
    accountNumber: normalizeCustomerNotesBag(c.notes).accountNumber,
    bankName: normalizeCustomerNotesBag(c.notes).bankName,
    autoDebitDay: normalizeCustomerNotesBag(c.notes).autoDebitDay,
    cars: customerRecordToCarFormItems(c),
    businessInfo: customerBusinessInfoToForm(c.businessInfo),
    fireInsuranceLocations: [createEmptyCustomerFireInsuranceLocation()],
    specialDates: [],
    customFields: [],
    crmExtensionFields: { ...(c.crmExtension?.fields ?? {}) },
    inflowSource: c.inflowSource ?? '',
    referrerName: c.referrerName ?? '',
    smsOptOut: c.smsOptOut === true,
    contractStatus: c.contractStatus ?? 'CONTRACTED',
  }
}

export function normalizeCustomerEditCarYearForApi(raw: string | undefined): string {
  return String(raw ?? '').replace(/\D/g, '')
}

export function normalizeCustomerEditRenewalDateForApi(raw: string | undefined): string {
  const s = String(raw ?? '').trim()
  if (!s) {
    return ''
  }
  const head = s.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : ''
}

/** 생년월일 저장용 — 빈 값은 `''`, 유효 YYYY-MM-DD만 허용, 그 외는 payload 에서 제외(null). */
export function normalizeBirthDateForSaveApi(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim()
  if (!s) {
    return ''
  }
  const head = s.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : null
}
