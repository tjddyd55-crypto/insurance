import { isFileThumbRenderable } from './materialShareEffectiveThumb.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @returns {Promise<number>}
 */
export async function runtimeEnqueueThumbBackfill(executor) {
  const { rowCount } = await executor.query(
    `UPDATE material_share_files f SET
      thumb_status = 'pending',
      thumb_error = NULL,
      thumb_locked_at = NULL,
      thumb_updated_at = NOW(),
      updated_at = NOW()
     FROM material_shares m
     WHERE m.id = f.material_id
       AND m.deleted_at IS NULL
       AND f.thumb_storage_key IS NULL
       AND f.thumb_status IN ('none', 'failed')
       AND (f.thumb_attempts < 3 OR f.thumb_status = 'none')
       AND (
         f.kind IN ('image', 'pdf', 'html')
         OR (f.kind = 'office' AND f.conversion_status = 'done')
       )`,
  )
  return rowCount ?? 0
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 * @param {number} fileId
 */
export async function markMaterialShareFileThumbPending(executor, fileId) {
  await executor.query(
    `UPDATE material_share_files SET
      thumb_status = 'pending',
      thumb_error = NULL,
      thumb_locked_at = NULL,
      thumb_updated_at = NOW(),
      updated_at = NOW()
     WHERE id = $1`,
    [fileId],
  )
}

/**
 * @param {object} fileRow
 * @returns {boolean}
 */
export function shouldQueueMaterialShareThumb(fileRow) {
  if (fileRow.thumb_storage_key) return false
  return isFileThumbRenderable(fileRow)
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} materialId
 * @param {{ all?: boolean }} [opts]
 */
export async function enqueueMaterialShareThumbRegeneration(pool, materialId, opts = {}) {
  const all = Boolean(opts.all)
  const { rows: files } = await pool.query(
    `SELECT * FROM material_share_files WHERE material_id = $1 ORDER BY sort_order, id`,
    [materialId],
  )
  let count = 0
  for (const f of files) {
    if (!isFileThumbRenderable(f)) continue
    if (!all && f.thumb_storage_key && f.thumb_status !== 'failed') continue
    if (!all && !f.thumb_storage_key && f.thumb_status === 'pending') continue
    if (!all && !f.thumb_storage_key && f.thumb_status === 'processing') continue
    if (all || !f.thumb_storage_key || f.thumb_status === 'failed') {
      await pool.query(
        `UPDATE material_share_files SET
          thumb_status = 'pending',
          thumb_error = NULL,
          thumb_attempts = CASE WHEN $2::BOOLEAN THEN 0 ELSE thumb_attempts END,
          thumb_locked_at = NULL,
          thumb_updated_at = NOW(),
          updated_at = NOW()
         WHERE id = $1`,
        [f.id, all],
      )
      count += 1
    }
  }
  return count
}

/**
 * @param {import('pg').Pool} pool
 * @param {number} materialId
 * @param {number} fileId
 */
export async function enqueueSingleMaterialShareThumbRegeneration(pool, materialId, fileId) {
  const { rows } = await pool.query(
    `SELECT * FROM material_share_files WHERE id = $1 AND material_id = $2`,
    [fileId, materialId],
  )
  const file = rows[0]
  if (!file || !isFileThumbRenderable(file)) {
    return false
  }
  await pool.query(
    `UPDATE material_share_files SET
      thumb_status = 'pending',
      thumb_error = NULL,
      thumb_attempts = 0,
      thumb_locked_at = NULL,
      thumb_updated_at = NOW(),
      updated_at = NOW()
     WHERE id = $1`,
    [fileId],
  )
  return true
}