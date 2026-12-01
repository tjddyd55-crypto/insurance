import { safeQuery } from '../utils/dbSafeQuery.js'
import { getR2PublicCdnBase, r2DeleteStorageObjectOrThrow } from './consentStorage.js'
import {
  assertInsuranceUserOrLegacyStorageKey,
} from './insuranceStorageLayout.js'

function parseStorageObjectKeyFromPublicUrl(fileUrl) {
  const base = getR2PublicCdnBase().replace(/\/$/, '')
  const u = String(fileUrl ?? '').trim()
  if (!u.startsWith(`${base}/`)) {
    return null
  }
  return u.slice(base.length + 1).replace(/^\//, '')
}

/**
 * 차량 삭제 시 연결된 첨부파일을 고객 파일 삭제 정책과 동일하게 soft-delete + R2 삭제 + quota 복원.
 *
 * @param {import('pg').PoolClient} client
 * @param {object} params
 * @param {number} params.carId
 * @param {number} params.customerId
 * @param {string} params.userId
 * @param {number} params.gaId
 * @param {string} params.gaIdPath
 */
export async function softDeleteCustomerCarAttachments(client, params) {
  const { carId, customerId, userId, gaId, gaIdPath } = params
  const rows = await safeQuery(
    client,
    `
    SELECT id, file_path, file_size
    FROM files
    WHERE customer_car_id = $1
      AND customer_id = $2
      AND user_id = $3
      AND ga_id = $4
      AND status = 'active'
      AND deleted_at IS NULL
    FOR UPDATE
    `,
    [carId, customerId, userId, gaId],
  )
  for (const row of rows.rows) {
    const fileId = Number(row.id)
    const sz = Number(row.file_size) || 0
    const rawPath = String(row.file_path ?? '').trim()
    const objectKey = /^https?:\/\//i.test(rawPath)
      ? parseStorageObjectKeyFromPublicUrl(rawPath)
      : rawPath

    await safeQuery(
      client,
      `
      UPDATE files
      SET deleted_at = NOW()
      WHERE id = $1
        AND user_id = $2
        AND ga_id = $3
        AND deleted_at IS NULL
      `,
      [fileId, userId, gaId],
    )

    await safeQuery(
      client,
      `
      UPDATE users
      SET storage_used = GREATEST(0, storage_used - $1)
      WHERE id = $2
        AND ga_id = $3
      `,
      [sz, userId, gaId],
    )

    if (
      objectKey &&
      assertInsuranceUserOrLegacyStorageKey(objectKey, [gaIdPath, String(gaId)], userId, {
        customerId,
      })
    ) {
      try {
        await r2DeleteStorageObjectOrThrow(objectKey)
      } catch (e) {
        console.warn('[CAR_ATTACHMENT_DELETE_R2_FAIL]', fileId, objectKey, e)
        throw Object.assign(new Error('연결된 첨부파일 저장소 삭제에 실패했습니다.'), { httpStatus: 502 })
      }
    }
  }
}