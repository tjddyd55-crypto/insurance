/**
 * 자료 공유 대표 썸네일 단일 진실 원천 (목록·상세·OG·cover-thumb 공통).
 */

/** @typedef {'ready'|'generating'|'failed'|'none'} EffectiveThumbUiStatus */

/**
 * @param {Array<{ sort_order?: number, id: number | string }>} files
 */
export function sortMaterialShareFiles(files) {
  return [...files].sort((a, b) => {
    const so = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
    if (so !== 0) return so
    return Number(a.id) - Number(b.id)
  })
}

/**
 * @param {object} file
 * @returns {boolean}
 */
export function isFileThumbRenderable(file) {
  const kind = String(file.kind ?? '')
  if (kind === 'image' || kind === 'pdf' || kind === 'html') return true
  if (kind === 'office') {
    const cs = String(file.conversion_status ?? 'none')
    return cs === 'done' || (cs === 'none' && Boolean(file.pdf_storage_key))
  }
  return false
}

/**
 * @param {object} file
 * @returns {EffectiveThumbUiStatus}
 */
export function mapFileThumbUiStatus(file) {
  if (file.thumb_storage_key) return 'ready'
  const thumbStatus = String(file.thumb_status ?? 'none')
  if (thumbStatus === 'pending' || thumbStatus === 'processing') return 'generating'
  if (thumbStatus === 'failed') return 'failed'
  if (!isFileThumbRenderable(file)) return 'none'
  if (thumbStatus === 'done' && !file.thumb_storage_key) return 'failed'
  return 'none'
}

/**
 * 대표로 쓸 파일 행 (thumb_storage_key 있는 첫 후보).
 * @param {object} material
 * @param {object[]} files
 * @returns {object | null}
 */
export function pickEffectiveThumbFile(material, files) {
  const sorted = sortMaterialShareFiles(files)
  const manualId =
    material.cover_file_id != null && material.cover_file_id !== ''
      ? Number(material.cover_file_id)
      : null

  if (manualId != null && Number.isFinite(manualId)) {
    const cover = sorted.find((f) => Number(f.id) === manualId)
    if (cover?.thumb_storage_key) return cover
  }
  for (const f of sorted) {
    if (f.thumb_storage_key) return f
  }
  return null
}

/**
 * @param {number | string} materialId
 * @param {Date | string | null | undefined} thumbUpdatedAt
 */
export function buildOwnerCoverThumbUrl(materialId, thumbUpdatedAt) {
  const base = `/api/material-shares/${materialId}/cover-thumb.jpg`
  if (!thumbUpdatedAt) return base
  const v = new Date(thumbUpdatedAt).getTime()
  if (!Number.isFinite(v) || v <= 0) return base
  return `${base}?v=${v}`
}

/**
 * @param {object} material
 * @param {object[]} files
 * @returns {{
 *   fileId: string | null,
 *   status: EffectiveThumbUiStatus,
 *   url: string | null,
 *   isManual: boolean,
 *   error: string | null,
 *   thumbUpdatedAt: string | null,
 * }}
 */
export function computeMaterialEffectiveThumb(material, files) {
  const sorted = sortMaterialShareFiles(files)
  const materialId = material.id
  const manualId =
    material.cover_file_id != null && material.cover_file_id !== ''
      ? Number(material.cover_file_id)
      : null

  const buildFromFile = (file, isManual, status) => {
    const ui = status ?? mapFileThumbUiStatus(file)
    const updated = file.thumb_updated_at ?? null
    return {
      fileId: String(file.id),
      status: ui,
      url: ui === 'ready' ? buildOwnerCoverThumbUrl(materialId, updated) : null,
      isManual,
      error: ui === 'failed' ? String(file.thumb_error ?? '').trim() || '썸네일 생성에 실패했습니다.' : null,
      thumbUpdatedAt: updated ? String(updated) : null,
    }
  }

  if (manualId != null && Number.isFinite(manualId)) {
    const cover = sorted.find((f) => Number(f.id) === manualId)
    if (cover) {
      if (cover.thumb_storage_key) return buildFromFile(cover, true, 'ready')
      const st = mapFileThumbUiStatus(cover)
      if (st === 'generating' || st === 'failed') return buildFromFile(cover, true, st)
    }
  }

  for (const f of sorted) {
    if (f.thumb_storage_key) return buildFromFile(f, false, 'ready')
  }

  for (const f of sorted) {
    if (mapFileThumbUiStatus(f) === 'generating') return buildFromFile(f, false, 'generating')
  }

  for (const f of sorted) {
    if (mapFileThumbUiStatus(f) === 'failed') return buildFromFile(f, false, 'failed')
  }

  return {
    fileId: null,
    status: 'none',
    url: null,
    isManual: false,
    error: null,
    thumbUpdatedAt: null,
  }
}