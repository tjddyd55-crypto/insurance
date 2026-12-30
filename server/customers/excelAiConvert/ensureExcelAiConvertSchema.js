/**
 * excel_ai_convert_jobs / excel_ai_convert_chunks idempotent DDL
 * @param {import('pg').Pool | { query: Function }} executor
 */
export async function ensureExcelAiConvertSchema(executor) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS excel_ai_convert_jobs (
      job_id UUID PRIMARY KEY,
      user_id TEXT NOT NULL,
      ga_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      stage TEXT NOT NULL DEFAULT 'queued',
      mode TEXT,
      original_file_name TEXT,
      mime_type TEXT,
      total_chunks INTEGER NOT NULL DEFAULT 0,
      completed_chunks INTEGER NOT NULL DEFAULT 0,
      failed_chunks INTEGER NOT NULL DEFAULT 0,
      converted_rows INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      result_file BYTEA,
      result_summary JSONB,
      job_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      source_file BYTEA,
      dismissed_at TIMESTAMPTZ,
      notification_sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS excel_ai_convert_jobs_user_ga_created_idx
      ON excel_ai_convert_jobs (user_id, ga_id, created_at DESC)
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS excel_ai_convert_jobs_status_idx
      ON excel_ai_convert_jobs (status)
      WHERE status IN ('queued', 'running')
  `)
  await executor.query(`
    CREATE TABLE IF NOT EXISTS excel_ai_convert_chunks (
      job_id UUID NOT NULL REFERENCES excel_ai_convert_jobs(job_id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      input_payload JSONB,
      result_payload JSONB,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error_code TEXT,
      lease_owner TEXT,
      lease_expires_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (job_id, chunk_index)
    )
  `)
  await executor.query(`
    CREATE INDEX IF NOT EXISTS excel_ai_convert_chunks_claim_idx
      ON excel_ai_convert_chunks (status, lease_expires_at)
      WHERE status IN ('pending', 'running')
  `)
  await executor.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'excel_ai_convert_jobs'
          AND column_name = 'user_id'
          AND data_type = 'integer'
      ) THEN
        ALTER TABLE excel_ai_convert_jobs
          ALTER COLUMN user_id TYPE TEXT USING user_id::text;
      END IF;
    END $$
  `)
}