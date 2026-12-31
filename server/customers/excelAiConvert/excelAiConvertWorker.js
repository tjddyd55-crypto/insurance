import { runExcelAiConvertChunk, mapChunkError } from './excelAiConvertChunkRunner.js'
import { CHUNK_WORKER_TICK_MS } from './excelAiConvertJobLimits.js'
import { ensureExcelAiConvertSchema } from './ensureExcelAiConvertSchema.js'
import { resolveUnstructuredBatchConcurrency } from './unstructuredExtract.js'

/** @type {ReturnType<typeof setInterval> | null} */
let workerTimer = null

const CHUNK_LEASE_RENEW_INTERVAL_MS = 45_000

/** @type {WeakMap<object, { active: number, claimChain: Promise<void> }>} */
const poolStateByStore = new WeakMap()

function getPoolState(store) {
  let state = poolStateByStore.get(store)
  if (!state) {
    state = { active: 0, claimChain: Promise.resolve() }
    poolStateByStore.set(store, state)
  }
  return state
}

/**
 * @param {object} store
 * @param {typeof process.env} env
 */
function scheduleFillWorkerSlots(store, env) {
  const state = getPoolState(store)
  state.claimChain = state.claimChain
    .then(() => fillWorkerSlots(store, env))
    .catch(() => fillWorkerSlots(store, env))
}

/**
 * @param {object} store
 * @param {typeof process.env} env
 */
async function fillWorkerSlots(store, env) {
  const state = getPoolState(store)
  const concurrency = resolveUnstructuredBatchConcurrency(env)
  while (state.active < concurrency) {
    const claimed = await store.claimNextChunk()
    if (!claimed) {
      break
    }
    state.active += 1
    void runClaimedChunk(store, claimed, env).finally(() => {
      state.active -= 1
      scheduleFillWorkerSlots(store, env)
    })
  }
}

/**
 * @param {object} store
 * @param {{ job: object, chunk: object }} claimed
 * @param {typeof process.env} env
 */
async function runClaimedChunk(store, claimed, env) {
  const { job, chunk } = claimed
  const jobCreatedMs =
    job._createdMs ?? (job.created_at ? new Date(job.created_at).getTime() : Date.now())

  let renewTimer = null
  if (typeof store.renewChunkLease === 'function') {
    renewTimer = setInterval(() => {
      void store.renewChunkLease(job.job_id, chunk.chunk_index)
    }, CHUNK_LEASE_RENEW_INTERVAL_MS)
    if (typeof renewTimer.unref === 'function') {
      renewTimer.unref()
    }
  }

  try {
    const testDelayMs = Number(env.EXCEL_AI_CONVERT_TEST_CHUNK_DELAY_MS)
    if (Number.isFinite(testDelayMs) && testDelayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, testDelayMs)
      })
    }
    const result = await runExcelAiConvertChunk({
      kind: chunk.kind,
      input_payload: chunk.input_payload ?? chunk.input_payload,
      jobMeta: job.job_meta ?? {},
      jobCreatedAt: jobCreatedMs,
      env,
    })
    await store.completeChunk(job.job_id, chunk.chunk_index, result.result_payload)
  } catch (error) {
    const mapped = mapChunkError(error)
    await store.failChunk(job.job_id, chunk.chunk_index, mapped)
  } finally {
    if (renewTimer) {
      clearInterval(renewTimer)
    }
  }
}

export function isExcelAiConvertDbSchemaNotReadyError(err) {
  return String(err?.code ?? '') === '42P01'
}

/**
 * @param {object} store pg or memory store with claimNextChunk, completeChunk, failChunk
 * @param {typeof process.env} [env]
 */
export async function runExcelAiConvertWorkerTick(store, env = process.env) {
  if (!store) {
    return
  }
  if (typeof store.reconcileJobsAndChunks === 'function') {
    await store.reconcileJobsAndChunks(env)
  }
  await fillWorkerSlots(store, env)
}

/**
 * @param {object} store
 * @param {typeof process.env} [env]
 * @param {number} [timeoutMs]
 */
export async function waitExcelAiConvertWorkerIdle(store, env = process.env, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    await runExcelAiConvertWorkerTick(store, env)
    const state = getPoolState(store)
    const pending =
      typeof store.hasPendingWork === 'function' ? await store.hasPendingWork() : false
    if (state.active === 0 && !pending) {
      return
    }
    if (Date.now() > deadline) {
      throw Object.assign(new Error('WORKER_IDLE_TIMEOUT'), { code: 'WORKER_IDLE_TIMEOUT' })
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 25)
    })
  }
}

/** @internal tests */
export function __getExcelAiConvertWorkerActiveCount(store) {
  return getPoolState(store).active
}

/**
 * @param {import('pg').Pool} pool
 * @param {{ enabled?: boolean, store?: object }} [options]
 */
export function startExcelAiConvertWorker(pool, options = {}) {
  if (options.enabled === false) {
    return
  }
  if (workerTimer != null) {
    return
  }
  const store = options.store
  if (!store) {
    return
  }

  const tick = () => {
    void runExcelAiConvertWorkerTick(store).catch((err) => {
      if (isExcelAiConvertDbSchemaNotReadyError(err)) {
        return
      }
      console.error('[excel-ai-convert] worker_tick_failed', {
        code: err?.code,
        message: err instanceof Error ? err.message : 'unknown',
      })
    })
  }

  workerTimer = setInterval(tick, CHUNK_WORKER_TICK_MS)
  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref()
  }
  setTimeout(tick, 500)
}

/** @internal tests */
export function __stopExcelAiConvertWorkerForTests() {
  if (workerTimer) {
    clearInterval(workerTimer)
    workerTimer = null
  }
}

export async function ensureExcelAiConvertWorkerSchema(pool) {
  try {
    await ensureExcelAiConvertSchema(pool)
  } catch (err) {
    if (isExcelAiConvertDbSchemaNotReadyError(err)) {
      throw err
    }
    console.error('[excel-ai-convert] schema_ensure_failed', err?.message ?? err)
  }
}