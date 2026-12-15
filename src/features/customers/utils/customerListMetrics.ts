import type { CustomerRecord } from '../domain/types'
import { resolveCustomerInsuranceMetrics } from '../../../../shared/customerInsuranceMetrics.js'

export type CustomerListMetrics = {
  insuranceAge: number | null
  maturityYmd: string | null
}

export function getCustomerListMetrics(c: CustomerRecord): CustomerListMetrics {
  const metrics = resolveCustomerInsuranceMetrics({
    ssn: c.ssn,
    birth_date: c.birthDate,
    insurance_age: c.insuranceAge,
    next_age_date: c.nextAgeDate,
  })
  return { insuranceAge: metrics.insuranceAge, maturityYmd: metrics.maturityYmd }
}
