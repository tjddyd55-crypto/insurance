import { getPublicOrigin } from '../../lib/publicOrigin'

export function formatMaterialShareBytes(bytes: number): string {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function formatMaterialShareDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

/** 공개 페이지 절대 URL (origin + /m/:token) */
export function buildMaterialSharePublicPageUrl(shareToken: string): string {
  const token = String(shareToken ?? '').trim()
  const origin = getPublicOrigin().replace(/\/$/, '')
  const path = `/m/${encodeURIComponent(token)}`
  return origin ? `${origin}${path}` : path
}

export function fileAcceptFromAllowedTypes(allowedTypes: string[]): string {
  const parts: string[] = []
  if (allowedTypes.includes('image')) {
    parts.push('.jpg', '.jpeg', '.png', '.webp')
  }
  if (allowedTypes.includes('pdf')) parts.push('.pdf')
  if (allowedTypes.includes('office')) {
    parts.push('.ppt', '.pptx', '.doc', '.docx')
  }
  if (allowedTypes.includes('html')) parts.push('.html', '.htm')
  return parts.join(',')
}

export function conversionStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'pending':
      return '변환 대기'
    case 'processing':
      return '변환 중'
    case 'done':
      return '완료'
    case 'failed':
      return '실패'
    default:
      return '완료'
  }
}

export function isConversionInProgress(status: string | null | undefined): boolean {
  return status === 'pending' || status === 'processing'
}

export function isKakaoInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  return /KAKAOTALK/i.test(navigator.userAgent)
}