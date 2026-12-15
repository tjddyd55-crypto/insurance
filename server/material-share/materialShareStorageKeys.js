/**
 * 자료 공유 R2 키 (전용 prefix, 고객 첨부·청구 PDF 경로와 분리).
 * material-share/{ownerUserId}/{materialId}/{fileId}/original.{ext}
 * @param {{ ownerUserId: string, materialId: number | string, fileId: number | string, ext: string, variant: 'original' | 'converted.pdf' | 'thumb.jpg' }} p
 */
export function buildMaterialShareObjectKey(p) {
  const ownerUserId = String(p.ownerUserId ?? '').trim()
  const materialId = String(p.materialId ?? '').trim()
  const fileId = String(p.fileId ?? '').trim()
  if (!ownerUserId || !materialId || !fileId) {
    throw new Error('invalid material share storage key parameters')
  }
  const base = `material-share/${ownerUserId}/${materialId}/${fileId}`
  if (p.variant === 'original') {
    const ext = String(p.ext ?? 'bin').replace(/^\./, '').slice(0, 16) || 'bin'
    return `${base}/original.${ext}`
  }
  if (p.variant === 'converted.pdf') return `${base}/converted.pdf`
  if (p.variant === 'thumb.jpg') return `${base}/thumb.jpg`
  throw new Error('unknown material share storage variant')
}