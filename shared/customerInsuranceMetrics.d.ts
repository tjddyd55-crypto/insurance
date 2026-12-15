export function kstTodayCalendarDate(instant?: Date): Date
export function formatLocalYmd(date: Date): string
export function calculateInsuranceAgeFromBirthDate(birthDate: Date, today?: Date): { insuranceAge: number; maturityDate: Date }
export function parseBirthDateFromRrn(rrn: string): Date | null
export function calculateInsuranceAgeFromRrn(rrn: string, today?: Date): { insuranceAge: number; maturityDate: Date; birthDate: Date } | null
export function getSangnyeongDday(maturityYmd: string | null, today?: Date): number | null
export function resolveCustomerNextAgeDate(row: Record<string, unknown>, today?: Date): string | null
export function resolveCustomerInsuranceMetrics(row: Record<string, unknown>, today?: Date): { insuranceAge: number | null; maturityYmd: string | null; birthDateYmd: string | null }
export { normalizeCustomerGender, inferGenderFromResidentNumberDigits } from './customerGenderNormalize.js'
export function formatGenderLabel(gender: string | null): string
