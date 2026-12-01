import { formatKstDateDots } from '../../../utils/displayDateTime'

/** Date-only KST label for a vehicle attachment row (YYYY.MM.DD). */
export function formatCustomerCarAttachmentDate(iso: string | null | undefined): string {
  const text = formatKstDateDots(iso)
  return text || '—'
}
