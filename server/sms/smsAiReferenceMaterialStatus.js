/** @typedef {'available' | 'needs_review' | 'stopped' | 'expired'} SmsAiReferenceMaterialDbStatus */

export const SMS_AI_REFERENCE_MATERIAL_STATUSES = Object.freeze({
  available: 'available',
  needs_review: 'needs_review',
  stopped: 'stopped',
  expired: 'expired',
})

/** UI · API 별칭 → DB 값 */
const STATUS_ALIASES = Object.freeze({
  available: 'available',
  usable: 'available',
  active: 'available',
  '사용가능': 'available',
  '사용 가능': 'available',

  needs_review: 'needs_review',
  review: 'needs_review',
  '확인필요': 'needs_review',
  '확인 필요': 'needs_review',

  stopped: 'stopped',
  disabled: 'stopped',
  inactive: 'stopped',
  '사용중지': 'stopped',
  '사용 중지': 'stopped',

  expired: 'expired',
  '만료': 'expired',
})

/**
 * @param {string} input
 * @returns {{ ok: true; status: SmsAiReferenceMaterialDbStatus } | { ok: false; reason: string }}
 */
export function normalizeReferenceMaterialStatusInput(input) {
  const raw = String(input ?? '').trim()
  if (!raw) {
    return { ok: false, reason: 'status_required' }
  }
  const key = raw.toLowerCase().replace(/\s+/g, ' ')
  const mapped = STATUS_ALIASES[raw] ?? STATUS_ALIASES[key] ?? STATUS_ALIASES[raw.replace(/\s/g, '')]
  if (!mapped) {
    return { ok: false, reason: 'invalid_status' }
  }
  return { ok: true, status: mapped }
}

/** @param {SmsAiReferenceMaterialDbStatus} status */
export function referenceMaterialStatusLabelKo(status) {
  switch (status) {
    case 'available':
      return '사용 가능'
    case 'needs_review':
      return '확인 필요'
    case 'stopped':
      return '사용 중지'
    case 'expired':
      return '만료'
    default:
      return status
  }
}