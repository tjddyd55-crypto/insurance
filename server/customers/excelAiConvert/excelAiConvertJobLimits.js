export const MAX_STORED_JOBS = 50
export const MAX_RUNNING_JOBS_PER_USER = 2
export const FINISHED_JOB_TTL_MS = 24 * 60 * 60 * 1000
export const TABULAR_CHUNK_ROWS = 500
export const CHUNK_LEASE_MS = 5 * 60 * 1000
export const CHUNK_WORKER_TICK_MS = 15_000
export const CHUNK_MAX_ATTEMPTS = 4

/**
 * @param {typeof process.env} [env]
 */
export function resolveExcelAiConvertJobMaxMs(env = process.env) {
  const raw = Number(env.EXCEL_AI_CONVERT_JOB_MAX_MS)
  if (Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw)
  }
  return 6 * 60 * 60 * 1000
}