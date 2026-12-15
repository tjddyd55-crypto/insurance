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

export function isMaterialShareThumbGenerating(
  status: string | null | undefined,
): boolean {
  return status === 'generating'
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

export function materialShareHasOfficeConversionPending(
  files: { kind: string; conversionStatus: string | null }[],
): boolean {
  return files.some((f) => f.kind === 'office' && isConversionInProgress(f.conversionStatus))
}

const EXT_KIND: Record<string, 'image' | 'pdf' | 'office' | 'html'> = {
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  webp: 'image',
  pdf: 'pdf',
  ppt: 'office',
  pptx: 'office',
  doc: 'office',
  docx: 'office',
  html: 'html',
  htm: 'html',
}

export function materialShareFileKindFromName(fileName: string): string | null {
  const lower = String(fileName ?? '').toLowerCase()
  const idx = lower.lastIndexOf('.')
  if (idx < 1) return null
  return EXT_KIND[lower.slice(idx + 1)] ?? null
}

export function materialShareValidateFileExtension(
  fileName: string,
  allowedTypes: string[],
): string | null {
  const kind = materialShareFileKindFromName(fileName)
  if (!kind) return `「${fileName}」은(는) 지원하지 않는 형식입니다.`
  if (!allowedTypes.includes(kind)) return `「${fileName}」은(는) 허용되지 않는 파일 형식입니다.`
  return null
}

export function isKakaoInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  return /KAKAOTALK/i.test(navigator.userAgent)
}