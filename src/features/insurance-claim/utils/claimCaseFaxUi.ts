export const CLAIM_FAX_GUIDANCE_TEXT =
  '보험회사 고객센터에 전화하여 보험금 청구용 팩스번호를 안내받아 주세요.'

export function formatClaimFaxDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11)
  if (digits.startsWith('02')) {
    if (digits.length <= 2) return digits
    if (digits.length <= 6) return `${digits.slice(0, 2)}-${digits.slice(2)}`
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`
  }
  if (digits.length <= 3) return digits
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
}

export function telHrefForPhone(phone: string): string {
  return `tel:${phone.replace(/\D/g, '')}`
}

export function showAdminFaxBlock(adminFaxNumber: string | null | undefined, manualMode: boolean): boolean {
  return Boolean(String(adminFaxNumber ?? '').trim()) && !manualMode
}