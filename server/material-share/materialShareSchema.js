/**
 * 업무편의 자료 공유 — 전용 스키마 (기존 테이블 ALTER 없음).
 * @param {import('pg').Pool | import('pg').PoolClient} executor
 */
export async function ensureMaterialShareSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS material_share_settings (
      id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      per_user_quota_bytes BIGINT NOT NULL DEFAULT 524288000,
      max_file_bytes BIGINT NOT NULL DEFAULT 31457280,
      max_files_per_material INTEGER NOT NULL DEFAULT 20,
      max_materials_per_user INTEGER NOT NULL DEFAULT 100,
      allowed_types TEXT[] NOT NULL DEFAULT ARRAY['image','pdf','office','html']::TEXT[],
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )
  `)
  await executor.query(`
    INSERT INTO material_share_settings (id)
    VALUES (1)
    ON CONFLICT (id) DO NOTHING
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS material_shares (
      id BIGSERIAL PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ga_id INTEGER REFERENCES ga_companies(id) ON DELETE SET NULL,
      share_token TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cover_file_id BIGINT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      allow_download BOOLEAN NOT NULL DEFAULT FALSE,
      view_count BIGINT NOT NULL DEFAULT 0,
      total_bytes BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ,
      CONSTRAINT material_shares_title_len CHECK (char_length(title) <= 100),
      CONSTRAINT material_shares_description_len CHECK (char_length(description) <= 1000)
    )
  `)

  await executor.query(`
    CREATE INDEX IF NOT EXISTS material_shares_owner_deleted_idx
    ON material_shares (owner_user_id, deleted_at)
    WHERE deleted_at IS NULL
  `)

  await executor.query(`
    CREATE TABLE IF NOT EXISTS material_share_files (
      id BIGSERIAL PRIMARY KEY,
      material_id BIGINT NOT NULL REFERENCES material_shares(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      ext TEXT NOT NULL DEFAULT '',
      size_bytes BIGINT NOT NULL DEFAULT 0,
      storage_key TEXT NOT NULL,
      pdf_storage_key TEXT,
      thumb_storage_key TEXT,
      page_count INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      conversion_status TEXT NOT NULL DEFAULT 'none',
      conversion_error TEXT,
      conversion_attempts INTEGER NOT NULL DEFAULT 0,
      conversion_locked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT material_share_files_kind_check CHECK (
        kind IN ('image', 'pdf', 'office', 'html')
      ),
      CONSTRAINT material_share_files_conversion_check CHECK (
        conversion_status IN ('none', 'pending', 'processing', 'done', 'failed')
      )
    )
  `)

  await executor.query(`
    CREATE INDEX IF NOT EXISTS material_share_files_material_sort_idx
    ON material_share_files (material_id, sort_order)
  `)

  await executor.query(`
    CREATE INDEX IF NOT EXISTS material_share_files_conversion_pending_idx
    ON material_share_files (conversion_status)
    WHERE conversion_status = 'pending'
  `)

  await executor.query(`
    ALTER TABLE material_share_files
    ADD COLUMN IF NOT EXISTS thumb_status TEXT NOT NULL DEFAULT 'none'
  `)
  await executor.query(`
    ALTER TABLE material_share_files
    ADD COLUMN IF NOT EXISTS thumb_error TEXT
  `)
  await executor.query(`
    ALTER TABLE material_share_files
    ADD COLUMN IF NOT EXISTS thumb_attempts INTEGER NOT NULL DEFAULT 0
  `)
  await executor.query(`
    ALTER TABLE material_share_files
    ADD COLUMN IF NOT EXISTS thumb_locked_at TIMESTAMPTZ
  `)
  await executor.query(`
    ALTER TABLE material_share_files
    ADD COLUMN IF NOT EXISTS thumb_updated_at TIMESTAMPTZ
  `)

  await executor.query(`
    ALTER TABLE material_share_files
    ADD COLUMN IF NOT EXISTS html_script_support TEXT
  `)

  await executor.query(`
    CREATE INDEX IF NOT EXISTS material_share_files_thumb_pending_idx
    ON material_share_files (thumb_status)
    WHERE thumb_status = 'pending'
  `)
}