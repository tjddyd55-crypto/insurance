const DEFAULTS = {
  enabled: true,
  perUserQuotaBytes: 524288000,
  maxFileBytes: 31457280,
  maxFilesPerMaterial: 20,
  maxMaterialsPerUser: 100,
  allowedTypes: ['image', 'pdf', 'office', 'html'],
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} pool
 */
export async function loadMaterialShareSettings(pool) {
  const { rows } = await pool.query(
    `SELECT enabled, per_user_quota_bytes, max_file_bytes, max_files_per_material,
            max_materials_per_user, allowed_types, updated_at, updated_by
     FROM material_share_settings WHERE id = 1`,
  )
  const row = rows[0]
  if (!row) return { ...DEFAULTS, updatedAt: null, updatedBy: null }
  return {
    enabled: Boolean(row.enabled),
    perUserQuotaBytes: Number(row.per_user_quota_bytes) || DEFAULTS.perUserQuotaBytes,
    maxFileBytes: Number(row.max_file_bytes) || DEFAULTS.maxFileBytes,
    maxFilesPerMaterial: Number(row.max_files_per_material) || DEFAULTS.maxFilesPerMaterial,
    maxMaterialsPerUser: Number(row.max_materials_per_user) || DEFAULTS.maxMaterialsPerUser,
    allowedTypes: Array.isArray(row.allowed_types) ? row.allowed_types : DEFAULTS.allowedTypes,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }
}

/**
 * @param {import('pg').Pool} pool
 * @param {Partial<typeof DEFAULTS>} patch
 * @param {string} updatedBy
 */
export async function updateMaterialShareSettings(pool, patch, updatedBy) {
  const current = await loadMaterialShareSettings(pool)
  const next = {
    enabled: patch.enabled ?? current.enabled,
    perUserQuotaBytes: patch.perUserQuotaBytes ?? current.perUserQuotaBytes,
    maxFileBytes: patch.maxFileBytes ?? current.maxFileBytes,
    maxFilesPerMaterial: patch.maxFilesPerMaterial ?? current.maxFilesPerMaterial,
    maxMaterialsPerUser: patch.maxMaterialsPerUser ?? current.maxMaterialsPerUser,
    allowedTypes: patch.allowedTypes ?? current.allowedTypes,
  }
  validateSettingsNumbers(next)
  await pool.query(
    `UPDATE material_share_settings SET
      enabled = $1,
      per_user_quota_bytes = $2,
      max_file_bytes = $3,
      max_files_per_material = $4,
      max_materials_per_user = $5,
      allowed_types = $6::TEXT[],
      updated_at = NOW(),
      updated_by = $7
     WHERE id = 1`,
    [
      next.enabled,
      next.perUserQuotaBytes,
      next.maxFileBytes,
      next.maxFilesPerMaterial,
      next.maxMaterialsPerUser,
      next.allowedTypes,
      updatedBy,
    ],
  )
  return loadMaterialShareSettings(pool)
}

/**
 * @param {typeof DEFAULTS} s
 */
export function validateSettingsNumbers(s) {
  const maxFile = Number(s.maxFileBytes)
  const quota = Number(s.perUserQuotaBytes)
  if (!Number.isFinite(maxFile) || maxFile < 1 || maxFile > 100 * 1024 * 1024) {
    throw Object.assign(new Error('파일당 최대 크기가 올바르지 않습니다.'), { httpStatus: 400 })
  }
  if (!Number.isFinite(quota) || quota < 1 || quota > 10 * 1024 * 1024 * 1024) {
    throw Object.assign(new Error('사용자 용량 한도가 올바르지 않습니다.'), { httpStatus: 400 })
  }
  const maxFiles = Number(s.maxFilesPerMaterial)
  const maxMaterials = Number(s.maxMaterialsPerUser)
  if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 100) {
    throw Object.assign(new Error('자료당 파일 수 한도가 올바르지 않습니다.'), { httpStatus: 400 })
  }
  if (!Number.isInteger(maxMaterials) || maxMaterials < 1 || maxMaterials > 1000) {
    throw Object.assign(new Error('사용자별 자료 수 한도가 올바르지 않습니다.'), { httpStatus: 400 })
  }
  const allowed = Array.isArray(s.allowedTypes) ? s.allowedTypes : []
  const valid = new Set(['image', 'pdf', 'office', 'html'])
  if (!allowed.length || allowed.some((t) => !valid.has(t))) {
    throw Object.assign(new Error('허용 파일 유형이 올바르지 않습니다.'), { httpStatus: 400 })
  }
}

export function settingsForClient(settings) {
  return {
    enabled: settings.enabled,
    maxFileBytes: settings.maxFileBytes,
    maxFilesPerMaterial: settings.maxFilesPerMaterial,
    maxMaterialsPerUser: settings.maxMaterialsPerUser,
    allowedTypes: settings.allowedTypes,
    perUserQuotaBytes: settings.perUserQuotaBytes,
  }
}